import { test, expect, type Page } from "@playwright/test"
import mqtt from "mqtt"
import fs from "fs"
import path from "path"
import { TOPIC_PREFIX } from "../lib/topic-prefix"
import { installCommand } from "../lib/install-command"

// /updates (docs/2026-12-05-update-page.md) against the local broker, like
// e2e/firmware-update-dialog.spec.ts: the "devices" are this test's own MQTT
// clients, answering a firmware trigger the way the firmware's
// FirmwareUpdater does. The release this designer ships, the releases on
// GitHub and the designer's own standing are stubbed per test through
// page.route(); only devices whose kind the stubbed release names can be
// updated, so devices other tests announce on the same broker are never
// touched.

const BROKER_URL = process.env.HIL_MQTT_WS_URL || "ws://localhost:9001"
const SHIPPED = "fw-2026.12.03.1"
const OLDER = "fw-2026.11.18.1"

interface FakeDevice {
  instanceId: string
  deviceId: string
  name: string
  triggers: Record<string, unknown>[]
}

test.describe("The update page", () => {
  let client: mqtt.MqttClient
  let made: FakeDevice[] = []
  let tag = ""

  test.beforeEach(async ({}, testInfo) => {
    // The tests of one file share the start of their ids; the end is each one's own.
    tag = testInfo.testId.slice(-10).toLowerCase()
    made = []
    client = await new Promise<mqtt.MqttClient>((resolve, reject) => {
      const c = mqtt.connect(BROKER_URL, { clientId: `e2e-updates-${tag}-${Date.now()}` })
      c.on("connect", () => resolve(c))
      c.on("error", reject)
    })
  })

  test.afterEach(async () => {
    for (const d of made) for (const leaf of ["hello", "status", "firmware"]) client.publish(`${TOPIC_PREFIX}/${d.instanceId}/${leaf}`, "", { retain: true })
    await new Promise((r) => setTimeout(r, 200))
    client.end()
  })

  // A device on the broker: its retained hello and status, and - when it is
  // given a way to answer - a firmware update carried out or refused.
  function device(name: string, build: string | undefined, opts: { online?: boolean; kind?: string; android?: string; answer?: "ok" | "fail" } = {}): FakeDevice {
    const d: FakeDevice = { instanceId: `e2e-upd-${tag}-${made.length}`, deviceId: opts.kind ?? `e2e-upd-kind-${tag}`, name: `${name} ${tag}`, triggers: [] }
    made.push(d)
    const hello = (fw: string | undefined) =>
      client.publish(
        `${TOPIC_PREFIX}/${d.instanceId}/hello`,
        JSON.stringify(opts.android ? { deviceId: d.deviceId, name: d.name, platform: "android", firmwareVersion: opts.android } : { deviceId: d.deviceId, name: d.name, firmwareBuild: fw }),
        { retain: true },
      )
    hello(build)
    client.publish(`${TOPIC_PREFIX}/${d.instanceId}/status`, opts.online === false ? "offline" : "online", { retain: true })
    client.subscribe(`${TOPIC_PREFIX}/${d.instanceId}/firmware`)
    client.on("message", (topic, message) => {
      if (topic !== `${TOPIC_PREFIX}/${d.instanceId}/firmware` || message.length === 0) return
      const trigger = JSON.parse(message.toString())
      d.triggers.push(trigger)
      client.publish(topic, "", { retain: true })
      const status = (body: object) => client.publish(`${TOPIC_PREFIX}/${d.instanceId}/deploy-status`, JSON.stringify({ deployId: trigger.updateId, ...body }))
      if (opts.answer === "fail") {
        status({ state: "downloading", percent: 10 })
        setTimeout(() => status({ state: "error", error: "Checksum mismatch" }), 200)
        return
      }
      status({ state: "downloading", percent: 50 })
      setTimeout(() => status({ state: "verifying" }), 150)
      setTimeout(() => status({ state: "rebooting" }), 300)
      setTimeout(() => hello(trigger.build), 600)
    })
    return d
  }

  async function stub(page: Page, kinds: string[], o: { build?: string; releases?: object; self?: object } = {}) {
    await page.route("**/api/firmware/release", (route) =>
      route.fulfill({
        json: {
          release: SHIPPED,
          devices: Object.fromEntries(kinds.map((k) => [k, { build: SHIPPED, file: `${k}.bin`, url: `http://127.0.0.1:3000/api/firmware/release/${k}.bin`, sha256: "ab".repeat(32), size: 1234, available: true, systemGeneration: "1.1" }])),
        },
      }),
    )
    await page.route("**/api/version", (route) => route.fulfill({ json: { designer: { build: o.build ?? SHIPPED }, systemGeneration: "1.1" } }))
    await page.route("**/api/updates/releases", (route) =>
      route.fulfill({ json: o.releases ?? { releases: [{ tag: SHIPPED, prerelease: false }], newest: SHIPPED } }),
    )
    if (o.self) await page.route("**/api/updates/designer", (route) => (route.request().method() === "GET" ? route.fulfill({ json: o.self }) : route.fallback()))
  }

  const row = (page: Page, d: FakeDevice) => page.locator(`li[data-device="${d.name}"]`)

  test("every device as its last hello left it: offline greyed, each with what it can do", async ({ page }) => {
    const kind = `e2e-upd-kind-${tag}`
    const current = device("Current", SHIPPED)
    const behind = device("Behind", OLDER)
    const off = device("Off", OLDER, { online: false })
    const tablet = device("Tablet", undefined, { android: "0.9.2", kind: `e2e-upd-android-${tag}` })
    const foreign = device("Foreign", OLDER, { kind: `e2e-upd-other-${tag}` })
    const ahead = device("Ahead", `${SHIPPED}-2-gabcdef1234`)
    await stub(page, [kind])
    await page.goto("/updates")

    await expect(row(page, current)).toContainText("up to date")
    await expect(row(page, behind).getByRole("button", { name: `Update to ${SHIPPED}` })).toBeVisible()
    await expect(row(page, off)).toContainText(`offline - last seen with ${OLDER}`)
    await expect(row(page, off)).toHaveAttribute("aria-disabled", "true")
    await expect(row(page, off).getByRole("button")).toHaveCount(0)
    await expect(row(page, tablet)).toContainText("Android 0.9.2")
    await expect(row(page, tablet).getByRole("link", { name: "updates through its own channel" })).toBeVisible()
    await expect(row(page, foreign)).toContainText("no release for this device")
    await expect(row(page, ahead)).toContainText("newer than this designer's release")
  })

  test("an online device is updated to the designer's firmware after one question", async ({ page }) => {
    const kind = `e2e-upd-kind-${tag}`
    const behind = device("Behind", OLDER, { answer: "ok" })
    await stub(page, [kind])
    await page.goto("/updates")
    await row(page, behind).getByRole("button", { name: `Update to ${SHIPPED}` }).click()
    await expect(row(page, behind).getByRole("alertdialog")).toContainText(`Update ${behind.name} to ${SHIPPED}? It restarts.`)
    await row(page, behind).getByRole("button", { name: "Update", exact: true }).click()
    await expect(row(page, behind)).toContainText(`Updated to ${SHIPPED}`, { timeout: 15_000 })
    expect(behind.triggers).toHaveLength(1)
    expect(behind.triggers[0]).toMatchObject({ deviceId: kind, build: SHIPPED, sha256: "ab".repeat(32), size: 1234, force: false })
    await expect(row(page, behind)).toContainText(SHIPPED)
  })

  test("?autoUpdate updates every online device that is behind, unasked, and goes on past a failure", async ({ page }) => {
    const kind = `e2e-upd-kind-${tag}`
    const one = device("One", OLDER, { answer: "ok" })
    const two = device("Two", OLDER, { answer: "fail" })
    const off = device("Off", OLDER, { online: false, answer: "ok" })
    const own = device("Own", `${OLDER}-3-gabcdef1234`, { answer: "ok" })
    const current = device("Current", SHIPPED, { answer: "ok" })
    await stub(page, [kind])
    await page.goto("/updates?autoUpdate")

    await expect(page.getByTestId("auto-update")).toHaveText("Auto update: 1 updated, 1 failed, 1 offline skipped.", { timeout: 30_000 })
    await expect(row(page, one)).toContainText(`Updated to ${SHIPPED}`)
    await expect(row(page, two)).toContainText("Checksum mismatch")
    expect(one.triggers).toHaveLength(1)
    expect(two.triggers).toHaveLength(1)
    // Not the offline one, not a build someone made themselves, not one up to date.
    expect(off.triggers).toHaveLength(0)
    expect(own.triggers).toHaveLength(0)
    expect(current.triggers).toHaveLength(0)
    // Read once: a reload does not start it again.
    await expect(page).toHaveURL(/\/updates$/)
  })

  test("the designer: the newest official release with one button, the reload to /updates after", async ({ page }) => {
    await stub(page, [], {
      build: "fw-2026.12.01.1",
      releases: { releases: [{ tag: "fw-2026.12.10.1", prerelease: false }, { tag: "fw-2026.12.09.1-pre.try", prerelease: true }, { tag: "fw-2026.12.01.1", prerelease: false }], newest: "fw-2026.12.10.1" },
      self: { canInstall: true, running: false, byHand: "curl ... | bash" },
    })
    const posted: unknown[] = []
    let gone = false
    await page.route("**/api/updates/designer", (route) => {
      if (route.request().method() !== "POST") return route.fallback()
      posted.push(route.request().postDataJSON())
      gone = true
      return route.fulfill({ status: 202, json: { started: true } })
    })
    await page.goto("/updates")
    await expect(page.getByTestId("designer-newest")).toHaveText("newest: fw-2026.12.10.1")
    await page.getByRole("button", { name: "Update designer to fw-2026.12.10.1" }).click()
    await expect(page.getByRole("alertdialog", { name: "Install the designer?" })).toContainText("Install fw-2026.12.10.1?")
    // Gone once started: the page then loads /updates again.
    await page.unroute("**/api/version")
    await page.route("**/api/version", (route) =>
      gone ? route.fulfill({ status: 503, body: "Schaltli is being updated - try again shortly.\n" }) : route.fulfill({ json: { designer: { build: "fw-2026.12.01.1" } } }),
    )
    const reloaded = page.waitForRequest((r) => r.isNavigationRequest() && new URL(r.url()).pathname === "/updates")
    await page.getByRole("button", { name: "Install", exact: true }).click()
    await expect(page.getByRole("status").filter({ hasText: "Updating the designer" })).toBeVisible()
    await reloaded
    expect(posted).toEqual([{}])
  })

  test("another version, a pre-release too, only chosen in the list - and a downgrade says so", async ({ page }) => {
    await stub(page, [], {
      build: "fw-2026.12.03.1",
      releases: { releases: [{ tag: "fw-2026.12.10.1", prerelease: false }, { tag: "fw-2026.12.09.1-pre.try", prerelease: true }, { tag: "fw-2026.12.01.1", prerelease: false }], newest: "fw-2026.12.10.1" },
      self: { canInstall: true, running: false, byHand: "curl ... | bash" },
    })
    const posted: unknown[] = []
    await page.route("**/api/updates/designer", (route) => {
      if (route.request().method() !== "POST") return route.fallback()
      posted.push(route.request().postDataJSON())
      return route.fulfill({ status: 409, json: { error: "stopped here by the test" } })
    })
    await page.goto("/updates")
    await page.getByText("Other version...").click()
    await expect(page.getByRole("button", { name: "Install this version" })).toBeDisabled()
    await page.getByLabel("Version").selectOption("fw-2026.12.09.1-pre.try")
    await page.getByRole("button", { name: "Install this version" }).click()
    await expect(page.getByRole("alertdialog")).toContainText("Install fw-2026.12.09.1-pre.try - a pre-release, made for trying out?")
    await page.getByRole("button", { name: "Install", exact: true }).click()
    await expect(page.getByRole("alert").filter({ hasText: "stopped here" })).toHaveText("stopped here by the test")
    expect(posted).toEqual([{ ref: "fw-2026.12.09.1-pre.try" }])

    await page.reload()
    await page.getByText("Other version...").click()
    await page.getByLabel("Version").selectOption("fw-2026.12.01.1")
    await page.getByRole("button", { name: "Install this version" }).click()
    await expect(page.getByRole("alertdialog")).toContainText("older than what runs (fw-2026.12.03.1): a downgrade")
  })

  test("offline: it says it can't check and offers no designer update", async ({ page }) => {
    await stub(page, [], { build: "fw-2026.12.01.1", releases: { error: "can't check - no internet (fetch failed)", releases: [], newest: null }, self: { canInstall: true, running: false, byHand: "x" } })
    await page.goto("/updates")
    await expect(page.getByTestId("designer-newest")).toHaveText("can't check - no internet (fetch failed)")
    await expect(page.getByRole("button", { name: /Update designer/ })).toHaveCount(0)
  })

  test("a designer not set up by the Pekaway script says so, shows the command, and refuses to start", async ({ page }) => {
    // The real routes: the dev server is no Pekaway.
    test.skip(process.platform === "linux" && fs.existsSync("/etc/systemd/system/schaltli-designer.service"), "this machine is a Pekaway")
    const self = await (await page.request.get("/api/updates/designer")).json()
    expect(self.canInstall).toBe(false)
    expect(self.reason).toContain("not set up by the Pekaway install script")
    const started = await page.request.post("/api/updates/designer", { data: {} })
    expect(started.status()).toBe(409)
    // A ref that is no release never reaches anything.
    expect((await page.request.post("/api/updates/designer", { data: { ref: 42 } })).status()).toBe(400)
    await page.goto("/updates")
    await expect(page.getByText(self.reason)).toBeVisible()
    await expect(page.getByText(self.byHand)).toBeVisible()
  })
})

test("the dashboard's button and the update page start the same command", () => {
  const flow = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deploy", "node-red-install-flow.json"), "utf8"))
  const exec = flow.find((n: { id: string }) => n.id === "5c4a17150a000004")
  expect(exec.command).toBe(installCommand())
  expect(installCommand("fw-2026.12.09.1-pre.try")).toBe(`${installCommand()} --ref fw-2026.12.09.1-pre.try`)
  // Nothing but a release name reaches the shell.
  for (const bad of ["fw-2026.12.09.1; rm -rf ~", "main", "$(reboot)", ""]) expect(() => installCommand(bad)).toThrow()
})
