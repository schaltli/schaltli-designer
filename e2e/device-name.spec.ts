import { test, expect, type Page } from "@playwright/test"
import mqtt from "mqtt"
import JSZip from "jszip"
import http from "node:http"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { COMBINED_TEST_PROJECT, loadProject } from "./helpers"
import { TOPIC_PREFIX } from "../lib/topic-prefix"
import { computeDdfHash } from "../lib/ddf-name"
import { serverLanAddress } from "../lib/server-lan-address"
import {
  DEVICE_NAME_REASONS,
  checkDeviceName,
  defaultDeviceName,
  deviceNameProblem,
  effectiveDeviceName,
  type DeviceNameProblem,
} from "../lib/device-name"

// The device name in the designer (docs/2026-12-02-device-name-and-commands.md,
// #87): the rules, and «Rename» in the deploy dialog against fake devices on
// the local broker (hil/local-broker.js), as deploy-dialog.spec.ts does.
// The boards' and the app's side is HIL's (hil/device-name.js).

const BROKER_URL = process.env.HIL_MQTT_WS_URL || "ws://localhost:9001"

// The same table as the firmware's test/test_device_name and the app's
// DeviceNameTest.kt: change one, change all three.
const CASES: [string, DeviceNameProblem][] = [
  ["", "none"],
  ["kueche", "none"],
  ["bad-oben-2", "none"],
  ["a", "none"],
  ["0", "none"],
  ["schaltli-e4b0c2a8f1d0", "none"],
  ["waveshare-touch-lcd-4v3b-e4b0c2a8f1d0", "too-long"],
  ["Kueche", "bad-character"],
  ["küche", "bad-character"],
  ["bad oben", "bad-character"],
  ["bad_oben", "bad-character"],
  ["bad.oben", "bad-character"],
  ["-kueche", "hyphen"],
  ["kueche-", "hyphen"],
  ["-", "hyphen"],
  ["all", "reserved"],
  ["all-lights", "none"],
  ["a".repeat(31), "none"],
  ["a".repeat(32), "too-long"],
]

test.describe("device name rules", () => {
  test("the table of cases, the reasons and the default", () => {
    for (const [name, problem] of CASES) expect(checkDeviceName(name), name).toBe(problem)
    expect(DEVICE_NAME_REASONS["bad-character"]).toBe("Only a-z, 0-9 and -")
    expect(DEVICE_NAME_REASONS["too-long"]).toBe("At most 31 characters")
    expect(DEVICE_NAME_REASONS.hyphen).toBe("Not at the start or end: -")
    expect(DEVICE_NAME_REASONS.reserved).toBe('"all" is reserved')
    expect(DEVICE_NAME_REASONS.taken).toBe("Another device is named the same")
    expect(defaultDeviceName("waveshare-touch-lcd-4v3b-E4B0C2A8F1D0")).toBe("schaltli-e4b0c2a8f1d0")
    expect(defaultDeviceName("waveshare-touch-lcd-4-A45EF775D")).toBe("schaltli-a45ef775d")
    expect(defaultDeviceName("android-1a2b3c4d")).toBe("android-1a2b3c4d")
    expect(defaultDeviceName("Board_X:E4B0C2A8F1D0")).toBe("schaltli-e4b0c2a8f1d0")
    expect(defaultDeviceName("")).toBe("schaltli")
    // An older app sent the phone's model in `name`: not a name, the default counts.
    expect(effectiveDeviceName("HUAWEI P20 Pro", "android-1a2b")).toBe("android-1a2b")
    expect(effectiveDeviceName("kueche", "android-1a2b")).toBe("kueche")
  })

  test("an online device's name is taken, an offline one's is free", () => {
    const devices = [
      { instanceId: "a", name: "kueche", online: true },
      { instanceId: "b", name: "bad", online: false },
      { instanceId: "C-1", online: true },
    ]
    expect(deviceNameProblem("kueche", "x", devices)).toBe("taken")
    expect(deviceNameProblem("bad", "x", devices)).toBe("none")
    expect(deviceNameProblem("schaltli-1", "x", devices)).toBe("taken")
    // Its own name is never taken from itself.
    expect(deviceNameProblem("kueche", "a", devices)).toBe("none")
    expect(deviceNameProblem("Kueche", "x", devices)).toBe("bad-character")
  })
})

test.describe("Rename in the deploy dialog", () => {
  let client: mqtt.MqttClient
  let server: http.Server
  let ddfUrl = ""
  let featuredHash = ""
  let plainHash = ""
  let ids: { named: string; other: string; offline: string; plain: string }
  let kinds: { featured: string; plain: string }
  const ddfBytes = new Map<string, Buffer>()

  const ddf = async (deviceId: string, features: string[]) => {
    const zip = new JSZip()
    zip.file(
      "device.json",
      JSON.stringify({
        device: { id: deviceId, name: "Fake board" },
        screen: { width: 400, height: 300, colorDepth: "16bit" },
        adornment: { svgPath: "adornment.svg" },
        hardwareButtons: [],
        fonts: [],
        supportedObjectTypes: ["text"],
        supportedFeatures: features,
      }),
    )
    zip.file(
      "adornment.svg",
      `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><rect id="screen" x="0" y="0" width="400" height="300" fill="none" stroke="none"/></svg>`,
    )
    return zip.generateAsync({ type: "nodebuffer" })
  }

  test.beforeEach(async ({}, testInfo) => {
    const t = testInfo.testId
    ids = { named: `e2e-name-a-${t}`, other: `e2e-name-b-${t}`, offline: `e2e-name-c-${t}`, plain: `e2e-name-d-${t}` }
    kinds = { featured: `e2e-name-kind-${t}`, plain: `e2e-name-plain-${t}` }
    const featured = await ddf(kinds.featured, ["device-name", "device-commands"])
    const plain = await ddf(kinds.plain, [])
    featuredHash = computeDdfHash(new Uint8Array(featured))
    plainHash = computeDdfHash(new Uint8Array(plain))
    ddfBytes.set("/featured.zip", featured)
    ddfBytes.set("/plain.zip", plain)
    server = http.createServer((req, res) => {
      const body = ddfBytes.get(req.url ?? "")
      res.writeHead(body ? 200 : 404, { "Content-Type": "application/zip" })
      res.end(body ?? "")
    })
    await new Promise<void>((resolve) => server.listen(0, resolve))
    const lanIp = serverLanAddress()
    test.skip(!lanIp, "No LAN-reachable address found on this machine to serve the fake devices' DDFs from")
    ddfUrl = `http://${lanIp}:${(server.address() as { port: number }).port}`
    client = await new Promise<mqtt.MqttClient>((resolve, reject) => {
      const c = mqtt.connect(BROKER_URL, { clientId: `e2e-device-name-${t}` })
      c.on("connect", () => resolve(c))
      c.on("error", reject)
    })
  })

  test.afterEach(async () => {
    for (const id of Object.values(ids)) {
      client.publish(`${TOPIC_PREFIX}/${id}/hello`, "", { retain: true })
      client.publish(`${TOPIC_PREFIX}/${id}/status`, "", { retain: true })
    }
    await new Promise((r) => setTimeout(r, 200))
    client.end()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    for (const kind of Object.values(kinds)) {
      await rm(join(__dirname, "..", ".data", "ddf", `${kind}.ddf.zip`), { force: true })
    }
  })

  const announce = (id: string, hello: object, online = true) => {
    client.publish(`${TOPIC_PREFIX}/${id}/hello`, JSON.stringify(hello), { retain: true })
    client.publish(`${TOPIC_PREFIX}/${id}/status`, online ? "online" : "offline", { retain: true })
  }

  async function openDialog(page: Page) {
    await loadProject(page, COMBINED_TEST_PROJECT)
    await page.getByRole("button", { name: "File" }).click()
    await page.getByRole("menuitem", { name: "Deploy to Device" }).click()
  }

  test("shows the name and the project, refuses bad and taken names, renames over name/set", async ({ page }, testInfo) => {
    const t = testInfo.testId.slice(-6).toLowerCase().replace(/[^a-z0-9]/g, "0")
    const name = `kueche-${t}`
    const otherName = `bad-${t}`
    const offlineName = `alt-${t}`
    announce(ids.named, {
      deviceId: kinds.featured,
      name,
      ddfHash: featuredHash,
      url: `${ddfUrl}/featured.zip`,
      project: { name: "Camper Main", exportedAt: "2026-12-01T10:00:00.000Z" },
    })
    announce(ids.other, { deviceId: kinds.featured, name: otherName, ddfHash: featuredHash, url: `${ddfUrl}/featured.zip` })
    announce(ids.offline, { deviceId: kinds.featured, name: offlineName, ddfHash: featuredHash, url: `${ddfUrl}/featured.zip` }, false)

    // The fake device answers name/set: «nope» is refused as a board would.
    const asked: { requestId: string; name: string }[] = []
    client.subscribe(`${TOPIC_PREFIX}/${ids.named}/name/set`)
    client.on("message", (topic, message) => {
      if (topic !== `${TOPIC_PREFIX}/${ids.named}/name/set` || message.length === 0) return
      const body = JSON.parse(message.toString())
      asked.push(body)
      const ok = body.name !== `nope-${t}`
      client.publish(
        `${TOPIC_PREFIX}/${ids.named}/name/result`,
        JSON.stringify(ok ? { requestId: body.requestId, ok, name: body.name } : { requestId: body.requestId, ok, error: "Another device is named the same" }),
      )
      if (ok) announce(ids.named, { deviceId: kinds.featured, name: body.name, ddfHash: featuredHash, url: `${ddfUrl}/featured.zip` })
    })

    await openDialog(page)
    const dialog = page.getByRole("dialog")
    await dialog.getByText(name, { exact: true }).click()
    await expect(dialog.getByTestId("device-project-line")).toContainText('Project on it: "Camper Main", exported')
    await expect(dialog.getByTestId("device-name")).toHaveText(name, { timeout: 10000 })

    await dialog.getByRole("button", { name: "Rename" }).click()
    const field = dialog.getByLabel("Device name")
    const save = dialog.getByRole("button", { name: "Save", exact: true })

    await field.fill("Küche")
    await expect(dialog.getByTestId("device-rename-message")).toHaveText("Only a-z, 0-9 and -")
    await expect(save).toBeDisabled()
    await field.fill("all")
    await expect(dialog.getByTestId("device-rename-message")).toHaveText('"all" is reserved')
    await field.fill(otherName)
    await expect(dialog.getByTestId("device-rename-message")).toHaveText("Another device is named the same")
    await expect(save).toBeDisabled()

    // An offline device's name may be taken: that is how a display is replaced.
    await field.fill(offlineName)
    await expect(dialog.getByTestId("device-rename-note")).toHaveText(
      `Its commands move from schaltli/cmnd/device/${name} to schaltli/cmnd/device/${offlineName}.`,
    )
    await expect(save).toBeEnabled()

    // The device's own refusal is shown as it gives it.
    await field.fill(`nope-${t}`)
    await save.click()
    await expect(dialog.getByTestId("device-rename-message")).toHaveText("Another device is named the same", { timeout: 10000 })

    await field.fill(offlineName)
    await save.click()
    await expect(dialog.getByTestId("device-rename-message")).toHaveText(
      `Renamed to "${offlineName}". Its commands now go to schaltli/cmnd/device/${offlineName}.`,
      { timeout: 10000 },
    )
    expect(asked.map((a) => a.name)).toEqual([`nope-${t}`, offlineName])
    await expect(dialog.getByTestId("device-name")).toHaveText(offlineName)
  })

  test("no Rename for a device whose description lacks device-name, or that is offline", async ({ page }, testInfo) => {
    const t = testInfo.testId.slice(-6).toLowerCase().replace(/[^a-z0-9]/g, "0")
    announce(ids.plain, { deviceId: kinds.plain, name: `plain-${t}`, ddfHash: plainHash, url: `${ddfUrl}/plain.zip` })
    announce(ids.offline, { deviceId: kinds.featured, name: `off-${t}`, ddfHash: featuredHash, url: `${ddfUrl}/featured.zip` }, false)
    await openDialog(page)
    const dialog = page.getByRole("dialog")
    await dialog.getByText(`plain-${t}`, { exact: true }).click()
    await expect(dialog.getByTestId("selected-device-details")).toHaveCount(1)
    // Long enough for the description to have been read.
    await page.waitForTimeout(3000)
    await expect(dialog.getByRole("button", { name: "Rename" })).toHaveCount(0)
    await dialog.getByText(`off-${t}`, { exact: true }).click()
    await page.waitForTimeout(3000)
    await expect(dialog.getByRole("button", { name: "Rename" })).toHaveCount(0)
  })

  test("an older app's model is shown beside its name", async ({ page }, testInfo) => {
    const t = testInfo.testId.slice(-6).toLowerCase().replace(/[^a-z0-9]/g, "0")
    announce(ids.plain, { deviceId: kinds.plain, name: `tablet-${t}`, model: "HUAWEI P20 Pro", platform: "android", ddfHash: plainHash, url: `${ddfUrl}/plain.zip` })
    await openDialog(page)
    const row = page.getByTestId("deploy-device").filter({ hasText: `tablet-${t}` })
    await expect(row).toContainText("HUAWEI P20 Pro")
  })
})
