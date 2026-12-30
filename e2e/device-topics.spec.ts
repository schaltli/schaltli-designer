import { test, expect, type Page } from "@playwright/test"
import fs from "fs"
import http from "node:http"
import path from "path"
import JSZip from "jszip"
import mqtt from "mqtt"
import { acceptLeaveWarnings, getMainCanvas, loadProject, objectTreeRow } from "./helpers"
import { seedRoundFixtureDdf, seedWaveshareDdf } from "./ddf-seed"
import { computeCombined } from "../lib/combined-topics"
import { historyWants } from "../lib/chart"
import { deviceDescriptionToProjectFields, parseDeviceDescriptionFile } from "../lib/device-description"
import { deviceGain } from "../lib/device-upgrade"
import {
  deviceTopicsNote,
  isDeviceTopic,
  missingDeviceTopics,
  projectTopicOf,
  readDeviceTopics,
  type DeviceTopic,
} from "../lib/device-topics"
import { batteryNamesTaken, batteryOn, batteryPrebuilt, withBattery, withoutBattery } from "../lib/device-battery"
import { ROLE_PALETTE } from "../lib/control-palette"
import { evaluate } from "../lib/live-value"
import { isLocalTopic, localInitialValues, localTopicsFeature } from "../lib/local-topics"
import { referenceEntries } from "../lib/placeholder-completion"
import { exportedTopics, projectSubscriptionTopics } from "../lib/render-screen"
import { serverLanAddress } from "../lib/server-lan-address"
import { SYSTEM_GENERATION_STRING } from "../lib/system-generation"
import { TOPIC_PREFIX } from "../lib/topic-prefix"

// Device topics (docs/2026-12-29-device-battery.md, module battery-designer):
// values the device supplies itself. Its DDF lists them, the project has them
// with `device: true` once «Display battery» is switched on; read-only, and
// never on the broker.

const OFFERED: DeviceTopic[] = [
  { topic: "device/battery", type: "numeric", unit: "%", examples: ["80"] },
  { topic: "device/charging", type: "boolean", examples: ["true"] },
]
const BATTERY = { id: "t-bat", topic: "device/battery", type: "numeric", examples: ["80"], device: true } as any
const CHARGING = { id: "t-chg", topic: "device/charging", type: "text", examples: ["true"], device: true } as any
const reads = (...topics: string[]) => [{ objects: topics.map((topic, i) => ({ id: `o${i}`, type: "bar", properties: { topic } })) }] as any

test.describe("device topics: the core", () => {
  test("the DDF's list is read; an entry without a usable name is left out", async () => {
    expect(readDeviceTopics(OFFERED)).toEqual(OFFERED)
    expect(readDeviceTopics(undefined)).toEqual([])
    expect(readDeviceTopics([null, { type: "numeric" }, { topic: "a/#" }, { topic: "a b" }, { topic: "x", type: "new" }, { topic: "x" }])).toEqual([{ topic: "x", type: "text" }])

    const bytes = fs.readFileSync(path.join(__dirname, "..", "public", "ddf", "waveshare-touch-lcd-4v3b.ddf.zip"))
    const fieldsOf = async (deviceTopics?: unknown) => {
      const zip = await JSZip.loadAsync(bytes)
      const manifest = JSON.parse(await zip.file("device.json")!.async("string"))
      if (deviceTopics) manifest.deviceTopics = deviceTopics
      else delete manifest.deviceTopics
      zip.file("device.json", JSON.stringify(manifest))
      const changed = await zip.generateAsync({ type: "nodebuffer" })
      return deviceDescriptionToProjectFields(await parseDeviceDescriptionFile(changed), changed.toString("base64"))
    }
    expect((await fieldsOf(OFFERED)).deviceTopics).toEqual(OFFERED)
    expect((await fieldsOf()).deviceTopics).toEqual([])
  })

  test("the declaration decides, not the name; a yes/no is a text to the project", () => {
    expect(isDeviceTopic([BATTERY], "device/battery")).toBe(true)
    expect(isDeviceTopic([{ ...BATTERY, device: undefined }], "device/battery")).toBe(false)
    expect(isLocalTopic([BATTERY], "device/battery")).toBe(true)
    expect(OFFERED.map(projectTopicOf)).toEqual([
      { topic: "device/battery", type: "numeric", examples: ["80"], device: true },
      { topic: "device/charging", type: "text", examples: ["true"], device: true },
    ])
  })

  test("switched on, the project has what the device offers of the two; off again, as before", () => {
    const soc = { id: "t", topic: "van/soc", type: "numeric", examples: [] } as any
    const on = withBattery([soc], OFFERED)
    expect(on.map((t) => [t.topic, t.device])).toEqual([["van/soc", undefined], ["device/battery", true], ["device/charging", true]])
    expect([batteryOn([soc]), batteryOn(on)]).toEqual([false, true])
    expect(withoutBattery(on)).toEqual([soc])
    expect(withBattery([], OFFERED.slice(0, 1)).map((t) => t.topic)).toEqual(["device/battery"])
    // A topic of the broker's by that name is the project's own, on or off.
    const named = { ...BATTERY, device: undefined }
    expect([batteryOn([named]), batteryNamesTaken([named], OFFERED), withoutBattery([named])]).toEqual([false, ["device/battery"], [named]])
  })

  test("the prebuilt: an icon by level and a bolt, no number, nothing without a value", () => {
    const build = (topics: any[], assets: any[] = []) => batteryPrebuilt({ topics, assets, palette: ROLE_PALETTE, sized: (i) => i })
    const { table, assets } = build([BATTERY, CHARGING])
    const [level, bolt] = table.children!.map((c) => c.properties!.liveValues[0])
    expect(table.children!.map((c) => c.type)).toEqual(["icon", "icon"])
    const nameOf = (lv: any, value?: string) => {
      const { result } = evaluate(lv, value)
      return result?.kind === "icon" ? assets.find((a) => a.id === result.icon)?.name : undefined
    }
    expect(["100", "90", "85", "50", "35", "10", "5", "0"].map((v) => nameOf(level, v))).toEqual(
      ["battery", "battery", "battery-80", "battery-60", "battery-40", "battery-20", "battery-outline", "battery-outline"].map((n) => `mdi:${n}`),
    )
    expect(["true", "false", undefined].map((v) => nameOf(bolt, v))).toEqual(["mdi:lightning-bolt", undefined, undefined])
    expect(nameOf(level, undefined)).toBeUndefined()
    // No charging from the device, no bolt; an icon the project has is used.
    expect(build([BATTERY]).table.children).toHaveLength(1)
    expect(build([BATTERY, CHARGING], [{ id: "mine", type: "icon", name: "mdi:battery", data: "", size: 0 }]).assets.map((a) => a.name)).not.toContain("mdi:battery")
  })

  test("never subscribed, never recorded, and no local topic to Deploy; the preview starts at the example", () => {
    const project = { topics: [BATTERY, CHARGING, { id: "t", topic: "van/soc", type: "numeric", examples: [] }], screens: reads("device/battery", "van/soc") } as any
    const subscribed = projectSubscriptionTopics(project)
    expect(subscribed).toContain("van/soc")
    expect(subscribed).not.toContain("device/battery")
    expect(localTopicsFeature(project.topics)).toBeNull()
    expect(localInitialValues(project.topics)).toEqual({ "device/battery": "80", "device/charging": "true" })

    const chart = (topic: string) => ({ id: topic, type: "chart", properties: { mode: "time", left: { scale: "auto" }, series: [{ id: "s", source: { kind: "topic", topic }, valueKind: "level", draw: "line" }] } })
    const wants = JSON.stringify(historyWants({ topics: project.topics, screens: [{ objects: [chart("device/battery"), chart("van/soc")] }] }))
    expect(wants).toContain("van/soc")
    expect(wants).not.toContain("device/battery")
  })

  test("a combined topic computes from one", () => {
    const low = { id: "c", name: "low", mode: "all", conditions: [{ source: { namespace: "topic", path: "device/battery" }, op: "<", operand: "20" }] } as any
    const at = (value: string | undefined) => computeCombined([low], () => value).get("low")
    expect([at("80"), at("15"), at(undefined)]).toEqual(["false", "true", undefined])
  })

  test("the export says local beside device, and nothing else changes", () => {
    const plain = { id: "t", topic: "van/soc", type: "numeric", examples: ["64"] } as any
    const project = {
      topics: [BATTERY, plain],
      settings: { deviceTopics: OFFERED },
      // Two a text names and nobody declared; the device could supply the first.
      screens: [{ objects: [{ id: "a", type: "text", properties: { text: "{topic:device/charging}{topic:van/new}" } }] }],
    } as any
    const out = exportedTopics(project)
    expect(out[0]).toEqual({ ...BATTERY, local: true })
    expect(out[1]).toEqual(plain)
    // Not switched on: not declared, so no device subscribes it.
    expect(out.slice(2).map((t) => t.topic)).toEqual(["van/new"])
    expect(project.topics[0].local).toBeUndefined()
  })

  test("the value search has them after the topics, marked, never «heard»", () => {
    const entries = referenceEntries("", [BATTERY, { id: "t", topic: "van/soc", type: "numeric", examples: [] }], [], [{ topic: "device/battery", type: "numeric", latest: "3" }])
    expect(entries[0].reference).toBe("topic:van/soc")
    expect(entries[1]).toMatchObject({ reference: "topic:device/battery", device: true, example: "80", heard: false })
  })

  test("a description that adds one is a gain, one that lacks one is not", () => {
    const have = { supportedObjectTypes: ["text"], supportedFeatures: [], deviceTopics: [] }
    expect(deviceGain(have, { ...have, deviceTopics: OFFERED })).toEqual({ newTypes: [], newFeatures: [], newTopics: ["device/battery", "device/charging"] })
    expect(deviceGain({ ...have, deviceTopics: OFFERED }, { ...have, supportedObjectTypes: ["text", "box"] })).toBeNull()
  })

  test("Deploy names what is read and not supplied, and what would supply it", () => {
    const project = { topics: [BATTERY, CHARGING], screens: reads("device/battery") }
    // Declared but read by nothing: not worth a word.
    expect(missingDeviceTopics(project, [])).toEqual(["device/battery"])
    expect(missingDeviceTopics(project, OFFERED)).toEqual([])

    const base = { device: "Kitchen", missing: ["device/battery"], released: OFFERED, updates: false }
    expect(deviceTopicsNote(base)).toBe('"Kitchen" does not supply device/battery. What reads it stays empty. A newer firmware supplies it.')
    expect(deviceTopicsNote({ ...base, platform: "android" })).toContain("A newer app supplies it.")
    expect(deviceTopicsNote({ ...base, released: [] })).toBe('"Kitchen" does not supply device/battery. What reads it stays empty.')
    // Deploy brings the board up to the release that has it: nothing to say.
    expect(deviceTopicsNote({ ...base, updates: true })).toBeNull()
    expect(deviceTopicsNote({ ...base, missing: [] })).toBeNull()
    expect(deviceTopicsNote({ ...base, missing: ["device/battery", "device/charging"] })).toContain("device/battery and device/charging. What reads them")
  })
})

// The round fixture with a battery: opening a project takes its settings from
// the device's description, so that is where the topics have to stand.
const WITH_BATTERY = "e2e-round-with-battery"
const onBattery = (project: any) => (project.settings.deviceId = WITH_BATTERY)

const SWITCH_TEST_PROJECT = path.join(__dirname, "..", "test-projects", "switch-test-project.zip")

async function projectFile(file: string, change: (project: any) => void): Promise<string> {
  const zip = await JSZip.loadAsync(fs.readFileSync(SWITCH_TEST_PROJECT))
  const project = JSON.parse(await zip.file("project.json")!.async("string"))
  change(project)
  zip.file("project.json", JSON.stringify(project))
  fs.writeFileSync(file, await zip.generateAsync({ type: "nodebuffer" }))
  return file
}

async function downloadProjectJson(page: Page): Promise<any> {
  await page.getByRole("button", { name: "File" }).click()
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Download Project" }).click()])
  const chunks: Buffer[] = []
  for await (const chunk of await download.createReadStream()) chunks.push(Buffer.from(chunk))
  return JSON.parse(await (await JSZip.loadAsync(Buffer.concat(chunks))).file("project.json")!.async("string"))
}

const picker = (page: Page, label: string) => page.locator("label[for]", { hasText: label }).locator("..").getByRole("combobox").first()
const valueField = (page: Page, topic: string) =>
  page.locator("label", { hasText: topic }).first().locator("xpath=../..").locator("input, textarea").first()

async function openTopics(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Topics", exact: true }).click()
}

async function switchBattery(page: Page) {
  await openTopics(page)
  await page.getByRole("checkbox", { name: "Display battery" }).click()
  await page.keyboard.press("Escape")
}

const textObject = { id: "obj-text", type: "text", zIndex: 5, x: 60, y: 120, width: 240, height: 30, properties: { text: "Akku ", color: "#000000" } }

test.describe("device topics: in the designer", () => {
  test.beforeEach(async () => {
    const seeded = (await seedRoundFixtureDdf()) && (await seedWaveshareDdf({ deviceId: WITH_BATTERY, mutateDeviceJson: (m) => void (m.deviceTopics = OFFERED) }))
    test.skip(!seeded, "schaltli-firmware not checked out alongside this repo")
  })

  test("«Display battery» is off: nothing offers it; switched on, a read picker does, a write picker never", async ({ page }, testInfo) => {
    await loadProject(page, await projectFile(testInfo.outputPath("p.zip"), onBattery))
    await objectTreeRow(page, "obj-switch-1").click()
    await picker(page, "Read topic").click()
    await expect(page.getByRole("listbox")).toBeVisible()
    await expect(page.getByRole("group", { name: "This device" })).toHaveCount(0)
    await page.keyboard.press("Escape")
    await page.getByTestId("palette-tab-prebuilt").click()
    await expect(page.getByTestId("prebuilt-own")).toHaveCount(0)

    await switchBattery(page)
    await expect(page.getByTestId("prebuilt-own").locator("[data-entry-id]")).toHaveText(["Display battery"])
    await objectTreeRow(page, "obj-switch-1").click()

    await picker(page, "Write topic").click()
    await expect(page.getByRole("listbox")).toBeVisible()
    await expect(page.getByRole("group", { name: "This device" })).toHaveCount(0)
    await page.keyboard.press("Escape")

    await picker(page, "Read topic").click()
    const group = page.getByRole("group", { name: "This device" })
    await expect(group.getByRole("option")).toHaveCount(2)
    await group.getByRole("option", { name: /device\/battery/ }).click()
    await expect(picker(page, "Read topic")).toContainText("device/battery")

    // Off again while the switch reads it: asked, kept, and marked.
    await openTopics(page)
    await page.getByRole("checkbox", { name: "Display battery" }).click()
    await expect(page.getByTestId("device-topics-off")).toContainText("device/battery")
    await page.getByRole("button", { name: "Keep it on" }).click()
    await expect(page.getByRole("checkbox", { name: "Display battery" })).toBeChecked()
    await page.getByRole("checkbox", { name: "Display battery" }).click()
    await page.getByRole("button", { name: "Switch off" }).click()
    await expect(page.getByTestId("device-topic")).toHaveCount(0)
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("not-supplied")).toContainText("Display battery is off")
    await switchBattery(page)
    await expect(page.getByTestId("not-supplied")).toHaveCount(0)

    // In the list of topics it stands on its own, not among MQTT's.
    await openTopics(page)
    await expect(page.getByTestId("device-topic")).toHaveCount(2)
    await expect(page.getByTestId("device-topic").first()).toContainText("device/battery")
    await expect(page.getByTestId("device-topic").first()).not.toContainText("Not supplied")
    await expect(page.getByRole("dialog").getByText("device/battery", { exact: true })).toHaveCount(1)
    await page.keyboard.press("Escape")

    const project = await downloadProjectJson(page)
    const added = project.topics.find((t: any) => t.topic === "device/battery")
    expect(added).toMatchObject({ type: "numeric", examples: ["80"], device: true })
    expect(added.local).toBeUndefined()
    expect(project.topics.filter((t: any) => t.topic.startsWith("device/"))).toHaveLength(2)
  })

  test("the prebuilt is placed with no broker: two icons side by side, their icons with them", async ({ page }, testInfo) => {
    await page.addInitScript(() => window.localStorage.setItem("schaltli-mqtt-connection", JSON.stringify({ websocketUrl: "ws://localhost:1" })))
    await loadProject(page, await projectFile(testInfo.outputPath("p.zip"), (p) => (onBattery(p), p.topics.push(BATTERY, CHARGING))))
    await page.getByTestId("palette-tab-prebuilt").click()
    await page.getByTestId("prebuilt-own").locator("[data-entry-id]").click()
    const { box } = await getMainCanvas(page)
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 5 })
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5)

    const project = await downloadProjectJson(page)
    const find = (objects: any[]): any[] => objects.flatMap((o) => [o, ...find(o.children ?? [])])
    const icons = find(project.screens.flatMap((s: any) => s.objects)).filter((o) => o.properties?.liveIconId)
    expect(icons.map((o) => o.properties.liveValues[0].source.path)).toEqual(["device/battery", "device/charging"])
    const ids = new Set(project.assets.map((a: any) => a.id))
    for (const icon of icons) for (const rule of icon.properties.liveValues[0].rules) expect(ids.has(rule.result.icon)).toBe(true)
  })

  test("a topic of the project's own by that name keeps the switch off", async ({ page }, testInfo) => {
    await loadProject(page, await projectFile(testInfo.outputPath("p.zip"), (p) => (onBattery(p), p.topics.push({ ...BATTERY, device: undefined }))))
    await openTopics(page)
    await expect(page.getByRole("checkbox", { name: "Display battery" })).toBeDisabled()
    await expect(page.getByTestId("device-topics")).toContainText("a topic of its own called device/battery")
  })

  test("a text's value search offers them, and the number comes without a decimal", async ({ page }, testInfo) => {
    await loadProject(page, await projectFile(testInfo.outputPath("p.zip"), (p) => (onBattery(p), p.topics.push(BATTERY), p.screens[0].objects.push(textObject))))
    await objectTreeRow(page, "obj-text").click()
    await page.locator("#text").click()
    await page.keyboard.press("End")
    await page.keyboard.type("{")
    await page.getByTestId("placeholder-picker").getByRole("group", { name: "This device" }).getByRole("option", { name: /device\/battery/ }).click()

    const project = await downloadProjectJson(page)
    expect(project.topics.find((t: any) => t.topic === "device/battery")).toMatchObject({ device: true })
    const [lv] = project.screens.flatMap((s: any) => s.objects).find((o: any) => o.id === "obj-text").properties.liveValues
    expect(lv.source).toEqual({ namespace: "topic", path: "device/battery" })
    expect(lv.format).toBeUndefined()
  })

  test("the preview shows the example, takes another value, and none when emptied", async ({ page }, testInfo) => {
    await loadProject(page, await projectFile(testInfo.outputPath("p.zip"), (p) => (onBattery(p), p.topics.push(BATTERY))))
    await page.getByRole("button", { name: "Preview", exact: true }).click()
    for (const source of ["Live", "Simulation"]) {
      await page.getByRole("button", { name: source, exact: true }).click()
      const field = valueField(page, "device/battery")
      await expect(field).toHaveValue("80")
      await field.fill("35")
      await expect(field).toHaveValue("35")
      await field.fill("")
      await expect(field).toHaveValue("")
      await expect(field).toHaveAttribute("placeholder", "no value yet")
      await field.fill("80")
    }
  })

  test("one this device does not supply is kept and marked, in the list and on what reads it", async ({ page }, testInfo) => {
    const file = await projectFile(testInfo.outputPath("p.zip"), (p) => {
      p.topics.push(BATTERY)
      p.screens[0].objects[0].properties.topic = "device/battery"
      p.screens[0].objects.push(textObject)
    })
    await loadProject(page, file)
    await objectTreeRow(page, "obj-switch-1").click()
    await expect(page.getByTestId("not-supplied")).toContainText("device/battery: Not supplied by this device")
    await objectTreeRow(page, "obj-text").click()
    await expect(page.getByTestId("not-supplied")).toHaveCount(0)

    await openTopics(page)
    await expect(page.getByTestId("device-topic")).toContainText("Not supplied by this device")
    // Still there to switch off, though this device could not switch it on.
    await expect(page.getByRole("checkbox", { name: "Display battery" })).toBeChecked()
  })
})

test("Deploy says what the device does not supply, and deploys all the same", async ({ page }, testInfo) => {
  const lanIp = serverLanAddress()
  test.skip(!lanIp, "No LAN-reachable address found on this machine to serve the fake device's DDF from")
  acceptLeaveWarnings(page)
  const deviceId = `e2e-devtopics-kind-${testInfo.testId}`
  const instance = `e2e-devtopics-${testInfo.testId}`
  const zip = new JSZip()
  zip.file(
    "device.json",
    JSON.stringify({
      device: { id: deviceId, name: "Older" },
      screen: { width: 360, height: 360, colorDepth: "24bit" },
      adornment: { svgPath: "adornment.svg" },
      fonts: [],
      supportedObjectTypes: ["text", "box", "bar", "button-group", "switch"],
    }),
  )
  zip.file("adornment.svg", `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360" viewBox="0 0 360 360"><rect id="screen" x="0" y="0" width="360" height="360" fill="none" stroke="none"/></svg>`)
  const body = await zip.generateAsync({ type: "nodebuffer" })
  const server = http.createServer((_req, res) => res.writeHead(200, { "Content-Type": "application/zip" }).end(body))
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const client = mqtt.connect(process.env.HIL_MQTT_WS_URL || "ws://localhost:9001", { clientId: instance })
  await new Promise<void>((resolve, reject) => client.once("connect", () => resolve()).once("error", reject))
  try {
    const url = `http://${lanIp}:${(server.address() as { port: number }).port}/older.zip`
    client.publish(`${TOPIC_PREFIX}/${instance}/hello`, JSON.stringify({ systemGeneration: SYSTEM_GENERATION_STRING, deviceId, name: "Older one", firmwareVersion: "1.0.0", url }), { retain: true })
    client.publish(`${TOPIC_PREFIX}/${instance}/status`, "online", { retain: true })

    const file = await projectFile(testInfo.outputPath("p.zip"), (p) => {
      p.settings.deviceId = deviceId
      p.topics.push(BATTERY)
      p.screens[0].objects[0].properties.topic = "device/battery"
    })
    await loadProject(page, file)
    await page.getByRole("button", { name: "File" }).click()
    await page.getByRole("menuitem", { name: "Deploy to Device" }).click()
    const dialog = page.getByRole("dialog")
    const row = dialog.getByTestId("deploy-device").filter({ hasText: "Older one" })
    await expect(row).toBeVisible({ timeout: 15000 })
    await row.click()
    await expect(dialog.getByTestId("device-topics-note")).toContainText('"Older one" does not supply device/battery. What reads it stays empty.', { timeout: 15000 })
    await expect(dialog.getByRole("button", { name: "Deploy", exact: true })).toBeEnabled()
  } finally {
    client.publish(`${TOPIC_PREFIX}/${instance}/hello`, "", { retain: true })
    client.publish(`${TOPIC_PREFIX}/${instance}/status`, "", { retain: true })
    await new Promise((r) => setTimeout(r, 200))
    client.end()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    fs.rmSync(path.join(__dirname, "..", ".data", "ddf", `${deviceId}.ddf.zip`), { force: true })
  }
})
