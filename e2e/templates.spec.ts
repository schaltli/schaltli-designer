import { test, expect, type Page } from "@playwright/test"
import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { chooseDevice, createProject, waitForDeviceGate, waitForEditorReady } from "./helpers"
import { createProjectStore } from "../lib/project-store"
import { createTemplateStore } from "../lib/template-store"
import { templateFromProject, withTemplate } from "../lib/templates"
import { isIconOnlyButton } from "../lib/button-shape"
import { noSettingsButtonNote } from "../lib/device-settings"
import { buildStarterProject, STARTER_DEMO_NAME } from "../deploy/demo/starter-project"

// Templates (lib/templates.ts, 2026-11-13): New Project offers, for every
// device, Empty or From template with the templates made for it. One comes
// with the designer, the VanPi starter for the Waveshare 4" built in the
// starter film; File > Save as Template adds the user's own.

const SHIPPED_DIR = path.join(__dirname, "..", "templates")
const STARTER_FILE = path.join(SHIPPED_DIR, "vanpi-4.json")
const STARTER_NAME = 'VanPi-Starter (4")'
const FOUR_INCH = "waveshare-touch-lcd-4"
const starter = JSON.parse(fs.readFileSync(STARTER_FILE, "utf8"))
const walk = (o: any): any[] => [o, ...(o.children ?? []).flatMap(walk)]

test("the shipped starter is neutral: every topic under schaltli/, no address of a van, the camera empty", () => {
  expect(starter.name).toBe(STARTER_NAME)
  expect(starter.deviceId).toBe(FOUR_INCH)
  const off = starter.topics.map((t: any) => t.topic).filter((t: string) => !t.startsWith("schaltli/"))
  expect(off).toEqual([])
  const objects = starter.screens.flatMap((s: any) => (s.objects ?? []).flatMap(walk))
  const read = objects
    .flatMap((o: any) => [o.properties?.topic, o.properties?.writeTopic, ...(o.properties?.liveValues ?? []).map((lv: any) => lv.source?.path)])
    .filter(Boolean)
  expect(read.filter((t: string) => t.includes("/") && !t.startsWith("schaltli/"))).toEqual([])
  // No address of the user's van anywhere in it.
  expect(JSON.stringify(starter)).not.toMatch(/192\.168\.|https?:\/\/(?!www\.w3\.org)/)
  for (const camera of objects.filter((o: any) => o.type === "camera")) expect(camera.properties.url).toBe("")
  // What a project takes from its device is left to the device.
  expect(starter.settings.deviceId).toBeUndefined()
  expect(starter.embeddedDdfZipBase64).toBeUndefined()
  expect(starter.fonts).toBeUndefined()
  // No icon nothing in it uses.
  const rest = JSON.stringify({ screens: starter.screens, combinedTopics: starter.combinedTopics, settings: starter.settings })
  expect(starter.assets.filter((a: any) => !rest.includes(`"${a.id}"`)).map((a: any) => a.name)).toEqual([])
  // Home is the screen it opens on: the first after the master.
  expect(starter.screens.find((s: any) => !s.isMaster).name).toBe("Home")
})

// The header (2026-11-13): a warning says what it warns of - its own red icon
// on its own place, side by side so several can show at once - and shows only
// while its value is past the limit, never for a value that has not come.
test("the starter's header: four warnings side by side, each its own icon, the theme switch on the right", () => {
  const master = starter.screens.find((s: any) => s.isMaster)
  // The red icons but the heater's flame, which says the heater is on.
  const isFlame = (o: any) => JSON.stringify(o.properties?.liveValues ?? []).includes("schaltli/state/heater/power")
  const warnings = master.objects.filter((o: any) => o.type === "icon" && o.properties.iconColor === "alarm" && !isFlame(o))
  const iconName = (id: string) => starter.assets.find((a: any) => a.id === id)?.name
  const seen = warnings
    .sort((a: any, b: any) => a.x - b.x)
    .map((o: any) => {
      const lv = o.properties.liveValues.find((v: any) => v.id === o.properties.liveIconId)
      expect(lv.otherwise).toBeUndefined()
      expect(lv.noValueYet).toBeUndefined()
      expect(lv.rules).toHaveLength(1)
      expect(lv.rules[0].result.kind).toBe("icon")
      return { shows: iconName(lv.rules[0].result.icon), reads: lv.source.path, when: lv.rules[0].op + lv.rules[0].operand }
    })
  expect(seen.map(({ reads, when }: any) => [reads, when])).toEqual([
    ["schaltli/state/temp/1/value", "<3"],
    ["schaltli/state/battery/soc", "<20"],
    ["schaltli/state/tank/1/level", "<10"],
    ["schaltli/state/tank/2/level", ">90"],
  ])
  // Each shows an icon of the template's, each another: frost the snowflake.
  for (const w of seen) expect(w.shows).toBeTruthy()
  expect(new Set(seen.map((w: any) => w.shows)).size).toBe(seen.length)
  expect(seen[0].shows).toBe("mdi:snowflake")
  // Side by side, none over another.
  const xs = warnings.map((o: any) => o.x).sort((a: number, b: number) => a - b)
  for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(warnings[0].width)
  // The heater on: a red flame, nothing while it is off.
  const flame = master.objects.find(isFlame)
  expect(flame.properties.iconColor).toBe("alarm")
  // As large as the warnings beside it.
  expect([flame.width, flame.height, flame.properties.sizeStep]).toEqual([warnings[0].width, warnings[0].height, warnings[0].properties.sizeStep])
  expect(flame.properties.liveValues[0].rules).toEqual([{ op: "==", operand: "off", result: { kind: "icon", icon: "" } }])
  // Light and dark switched in the header, not in the navigator.
  const themeSwitch = master.objects.find((o: any) => o.properties?.writeTopic === "schaltli/cmnd/theme")
  expect(themeSwitch.x + themeSwitch.width).toBeLessThanOrEqual(480)
  expect(themeSwitch.x).toBeGreaterThan(Math.max(...xs))
  expect(master.objects.find((o: any) => o.type === "navigator").properties.themeSwitch).toBe("none")
})

// The dimmers (2026-11-13): one table in one card, a row per dimmer - a
// longer name widens one column for all - each row named by the van
// (dimmer/<n>/name, its number until a name has come) and showing its own
// dimmer's level (three had read dimmer 1's).
test("the starter's header: a gear between the warnings and the flame opens the device settings, so Deploy warns of nothing", () => {
  // docs/2026-11-18-device-settings.md decision 6, tasks/device-settings-todo.md D4 (place A, the user 2026-11-27).
  const master = starter.screens.find((s: any) => s.isMaster)
  const gears = master.objects.filter((o: any) => o.type === "button" && o.properties.action?.type === "open-device-settings")
  expect(gears).toHaveLength(1)
  const [gear] = gears
  expect(isIconOnlyButton(gear)).toBe(true)
  expect(starter.assets.find((a: any) => a.id === gear.properties.iconAssetId)?.name).toBe("material-symbols:settings")
  const warnings = master.objects.filter((o: any) => o.type === "icon" && o.properties.iconColor === "alarm")
  const lastWarning = Math.max(...warnings.filter((o: any) => o.x < 300).map((o: any) => o.x + o.width))
  const flame = Math.min(...warnings.filter((o: any) => o.x >= 300).map((o: any) => o.x))
  expect(gear.x).toBeGreaterThanOrEqual(lastWarning)
  expect(gear.x + gear.width).toBeLessThanOrEqual(flame)
  expect(noSettingsButtonNote(starter)).toBeNull()
})

test("the starter's dimmers: one table, each row's name and value from its own dimmer", () => {
  const screen = starter.screens.find((s: any) => s.name === "Dimmer")
  const tables = screen.objects.flatMap(walk).filter((o: any) => o.properties?.grid === 1)
  expect(tables).toHaveLength(1)
  const cells = tables[0].children
  const rows = [...new Set(cells.map((c: any) => c.properties.cell.row))]
  expect(rows.length).toBeGreaterThan(0)
  for (const r of rows) {
    const row = cells.filter((c: any) => c.properties.cell.row === r)
    const slider = row.find((c: any) => c.type === "slider")
    const n = slider.properties.topic.match(/^schaltli\/state\/dimmer\/(\d+)\/level$/)[1]
    const lvs = row.filter((c: any) => c.type === "text").flatMap((t: any) => t.properties.liveValues ?? [])
    expect(lvs.map((lv: any) => lv.source.path).sort()).toEqual([`schaltli/state/dimmer/${n}/level`, `schaltli/state/dimmer/${n}/name`])
    expect(lvs.find((lv: any) => lv.source.path.endsWith("/name")).noValueYet).toEqual({ kind: "text", parts: [`Dimmer ${n}`] })
  }
})

// The energy diagram (2026-11-13): every node but the bus with an icon of the
// template's and a German name; the battery the car battery Power has, with
// its charge for the ring.
test("the starter's energy diagram: icons, German names, the battery's charge", () => {
  const diagram = starter.screens.flatMap((s: any) => (s.objects ?? []).flatMap(walk)).find((o: any) => o.type === "energy-diagram")
  const nodes = diagram.properties.nodes.filter((n: any) => n.role !== "bus")
  const iconName = (id: string) => starter.assets.find((a: any) => a.id === id)?.name
  expect(Object.fromEntries(nodes.map((n: any) => [n.name, iconName(n.iconAssetId)]))).toEqual({
    Solar: "mdi:white-balance-sunny",
    Batterie: "bxs:car-battery",
    Verbraucher: "mdi:power-plug",
    Landstrom: "mdi:transmission-tower",
    Lichtmaschine: "mdi:engine",
  })
  const battery = nodes.find((n: any) => n.role === "storage")
  expect(battery.chargeTopic).toBe("schaltli/state/battery/soc")
  const power = starter.screens.find((s: any) => s.name === "Power")
  expect(battery.iconAssetId).toBe(power.iconAssetId)
})

test("the store: shipped and own per device, a name only once, a shipped one stays", async ({}, testInfo) => {
  const store = createTemplateStore(testInfo.outputPath("data"), SHIPPED_DIR)
  const OTHER = "waveshare-touch-lcd-4v3b"
  expect(await store.list(FOUR_INCH)).toEqual([{ name: STARTER_NAME, deviceId: FOUR_INCH, shipped: true }])
  expect(await store.list(OTHER)).toEqual([])

  const project = {
    screens: [{ id: "s1", name: "Mine", iconAssetId: "icon-2", objects: [{ id: "o1", type: "label", properties: { topic: "a/b" } }] }],
    topics: [{ topic: "a/b" }, { topic: "unused/x" }],
    assets: [{ id: "icon-2", name: "mdi:home" }, { id: "icon-3", name: "mdi:unused" }],
    nextId: 7,
    settings: { deviceId: OTHER, deviceName: "4.3B", gridSize: 10 },
  }
  const template = templateFromProject("Zweiter Screen", project)
  // The device's own is left out, and the topics and icons nothing uses.
  expect(template.deviceId).toBe(OTHER)
  expect(template.settings).toEqual({ gridSize: 10 })
  expect(template.topics).toEqual([{ topic: "a/b" }])
  expect(template.assets).toEqual([{ id: "icon-2", name: "mdi:home" }])

  await store.create(template)
  expect(await store.list(OTHER)).toEqual([{ name: "Zweiter Screen", deviceId: OTHER, shipped: false }])
  expect((await store.list()).map((t) => t.name)).toEqual([STARTER_NAME, "Zweiter Screen"])
  expect((await store.read("zweiter screen")).screens).toEqual(project.screens)
  await expect(store.create({ ...template, name: "ZWEITER SCREEN" })).rejects.toMatchObject({ code: "taken" })
  // A name a shipped template has is taken too, and a shipped one is never removed.
  const shippedDir = testInfo.outputPath("shipped")
  fs.mkdirSync(shippedDir, { recursive: true })
  fs.writeFileSync(path.join(shippedDir, "one.json"), JSON.stringify({ ...template, name: "Shipped One" }))
  const withShipped = createTemplateStore(testInfo.outputPath("data"), shippedDir)
  await expect(withShipped.create({ ...template, name: "shipped one" })).rejects.toMatchObject({ code: "taken" })
  await expect(withShipped.remove("Shipped One")).rejects.toMatchObject({ code: "taken" })
  await expect(store.create({ ...template, name: "a/b" })).rejects.toMatchObject({ code: "invalid-name" })
  await expect(store.remove(STARTER_NAME)).rejects.toMatchObject({ code: "taken" })
  await store.remove("Zweiter Screen")
  expect(await store.list(OTHER)).toEqual([])

  // Made into a project, the device's own stays the device's.
  const fresh = { screens: [], topics: [], assets: [], nextId: 3, settings: { deviceId: "x", deviceName: "X" } }
  const made = withTemplate(fresh, { ...template, settings: { ...template.settings, deviceId: "y" } })
  expect(made.settings).toEqual({ deviceId: "x", deviceName: "X", gridSize: 10 })
  expect(made.nextId).toBe(7)
})

const startWith = (page: Page) => page.getByRole("group", { name: "Start with" })
const uniqueName = (what: string, testId: string) => `e2e ${what} ${testId.slice(0, 8)} ${Math.random().toString(36).slice(2, 8)}`

async function toNameStep(page: Page, deviceId: string) {
  await page.goto("/")
  await waitForDeviceGate(page)
  await chooseDevice(page, deviceId, "curated")
  await page.getByRole("button", { name: "Next", exact: true }).click()
  await expect(startWith(page)).toBeVisible()
}

test.describe("New Project from a template", () => {
  test('the 4" offers Empty or From template with the starter; made from it, the project opens on Home and is saved with its screens', async ({ page }, testInfo) => {
    const name = uniqueName("template", testInfo.testId)
    await toNameStep(page, FOUR_INCH)
    await expect(startWith(page).getByRole("radio", { name: "Empty" })).toBeChecked()
    await startWith(page).getByRole("radio", { name: "From template" }).check()
    await expect(startWith(page).getByRole("combobox", { name: "Template" })).toHaveValue(STARTER_NAME)
    await createProject(page, name)
    await waitForEditorReady(page)
    await expect(page.getByTestId("project-title")).toHaveText(name)
    await expect(page.getByText("Home", { exact: true }).first()).toBeVisible()

    const saved = (await (await page.request.get(`/api/projects/${encodeURIComponent(name)}`)).json()).project
    expect(saved.name).toBe(name)
    expect(saved.settings.deviceId).toBe(FOUR_INCH)
    expect(saved.screens.map((s: any) => s.name)).toEqual(starter.screens.map((s: any) => s.name))
    expect(saved.topics.length).toBe(starter.topics.length)
    // The device's own: its description and fonts, from the 4" chosen.
    expect(saved.embeddedDdfZipBase64?.length ?? 0).toBeGreaterThan(1000)
    expect(saved.fonts.length).toBeGreaterThan(0)
    await page.request.delete(`/api/projects/${encodeURIComponent(name)}`)
  })

  test("the starter's header is a Clock in style Text: the time from schaltli/clock, --:-- without one", async ({ page }, testInfo) => {
    // docs/2026-12-06-clock.md, C17: no schaltli/state/time any more.
    const header = starter.screens[0].objects.find((o: any) => o.id === "obj-27")
    expect(header.type).toBe("clock")
    expect(header.properties).toMatchObject({ style: "text", showDate: true, datePosition: "after" })
    expect(JSON.stringify(starter)).not.toContain("schaltli/state/time")
    const name = uniqueName("template clock", testInfo.testId)
    await toNameStep(page, FOUR_INCH)
    await startWith(page).getByRole("radio", { name: "From template" }).check()
    await createProject(page, name)
    await waitForEditorReady(page)
    const stored = (await (await page.request.get(`/api/projects/${encodeURIComponent(name)}`)).json()).project
    await page.request.delete(`/api/projects/${encodeURIComponent(name)}`)
    await page.goto("/test-render")
    await page.waitForFunction(() => (window as any).__testRenderReady === true)
    const saved = await page.evaluate((p) => (window as any).__withFontDataForTest(p), stored)
    // The test renderer draws resolved colours (the editor and the export apply the theme): the header's ink as the light theme gives it.
    saved.screens[0].objects.find((o: any) => o.id === "obj-27").properties.color = "#1d1b20"
    const draw = async (clock: string) => {
      const url: string = await page.evaluate((req) => (window as any).__renderScreenForTest(req), { project: saved, screenIndex: 0, topicOverrides: {}, clock })
      fs.writeFileSync(testInfo.outputPath(`starter-${clock === "none" ? "none" : "at"}.png`), Buffer.from(url.replace(/^data:image\/png;base64,/, ""), "base64"))
      return page.evaluate(([x, y, w, h]) => Array.from((document.querySelector("canvas") as HTMLCanvasElement).getContext("2d")!.getImageData(x, y, w, h).data), [header.x, header.y, header.width, header.height])
    }
    const at = await draw("2026-12-06T10:09:30+01:00")
    const none = await draw("none")
    let differ = 0
    for (let i = 0; i < at.length; i += 4) if (Math.abs(at[i] - none[i]) + Math.abs(at[i + 1] - none[i + 1]) + Math.abs(at[i + 2] - none[i + 2]) > 90) differ++
    expect(differ, "the time and the date where --:-- stood").toBeGreaterThan(40)
  })

  test("Empty stays as it was: no template's screens", async ({ page }, testInfo) => {
    const name = uniqueName("template empty", testInfo.testId)
    await toNameStep(page, FOUR_INCH)
    await createProject(page, name)
    await waitForEditorReady(page)
    const saved = (await (await page.request.get(`/api/projects/${encodeURIComponent(name)}`)).json()).project
    expect(saved.screens.some((s: any) => s.name === "Home")).toBe(false)
    expect(saved.topics.filter((t: any) => t.topic.startsWith("schaltli/"))).toEqual([])
    await page.request.delete(`/api/projects/${encodeURIComponent(name)}`)
  })

  test("Save as Template: the open project, offered from then on for its device", async ({ page }, testInfo) => {
    // The Knob: no other spec makes templates for it, so it has none of its own.
    const DEVICE = "waveshare-knob-1v8"
    const project = uniqueName("source", testInfo.testId)
    const template = uniqueName("own template", testInfo.testId)
    const made = uniqueName("from own", testInfo.testId)
    try {
      // A device without a template: From template is there, greyed out.
      await toNameStep(page, DEVICE)
      await expect(startWith(page).getByRole("radio", { name: "From template" })).toBeDisabled()
      await createProject(page, project)
      await waitForEditorReady(page)

      await page.getByRole("button", { name: "File" }).click()
      await page.getByRole("menuitem", { name: "Save as Template..." }).click()
      const dialog = page.getByRole("dialog", { name: "Save as Template" })
      await dialog.locator("#template-name").fill(template)
      await dialog.getByRole("button", { name: "Save Template" }).click()
      await expect(dialog).toHaveCount(0)

      const stored = (await (await page.request.get(`/api/templates/${encodeURIComponent(template)}`)).json()).template
      expect(stored.deviceId).toBe(DEVICE)
      expect(stored.fonts).toBeUndefined()
      expect(stored.embeddedDdfZipBase64).toBeUndefined()
      expect(stored.settings.deviceId).toBeUndefined()

      // New Project offers it for that device, and a project made from it has its screens.
      await page.getByRole("button", { name: "File" }).click()
      await page.getByRole("menuitem", { name: "New Project" }).click()
      await chooseDevice(page, DEVICE, "curated")
      await page.getByRole("button", { name: "Next", exact: true }).click()
      await startWith(page).getByRole("combobox", { name: "Template" }).selectOption(template)
      await expect(startWith(page).getByRole("radio", { name: "From template" })).toBeChecked()
      await createProject(page, made)
      await waitForEditorReady(page)
      await expect(page.getByTestId("project-title")).toHaveText(made)
      const saved = (await (await page.request.get(`/api/projects/${encodeURIComponent(made)}`)).json()).project
      expect(saved.screens.map((s: any) => s.name)).toEqual(stored.screens.map((s: any) => s.name))
      expect(saved.settings.deviceId).toBe(DEVICE)
    } finally {
      await page.request.delete(`/api/templates/${encodeURIComponent(template)}`)
      for (const p of [project, made]) await page.request.delete(`/api/projects/${encodeURIComponent(p)}`)
    }
  })
})

// npm run template:pull (scripts/template-pull.mjs): a shipped template from
// its golden copy on a designer - made neutral, and refused while it names
// something of one van.
test("template:pull writes the golden copy as a template, its camera emptied, and refuses one van's topics", async ({ request, baseURL }, testInfo) => {
  const golden = uniqueName("golden", testInfo.testId)
  const out = testInfo.outputPath("pulled.json")
  const project = {
    name: golden,
    screens: [{ id: "s1", name: "Home", objects: [{ id: "o1", type: "camera", x: 0, y: 0, width: 100, height: 80, properties: { url: "http://192.168.8.50/cam" } }, { id: "o2", type: "text", x: 0, y: 90, width: 100, height: 20, properties: { topic: "schaltli/state/battery/soc" } }] }],
    topics: [{ topic: "schaltli/state/battery/soc" }],
    assets: [],
    nextId: 3,
    settings: { deviceId: FOUR_INCH, deviceName: "4\"", gridSize: 20 },
  }
  const run = () => {
    const r = spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/template-pull.mjs", "--designer", baseURL!, "--project", golden, "--out", out, "--name", "Pulled"], { encoding: "utf8" })
    return { code: r.status, text: r.stdout + r.stderr }
  }
  try {
    expect((await request.post("/api/projects", { data: { name: golden, project } })).status()).toBe(201)
    const ok = run()
    expect(ok.code, ok.text).toBe(0)
    const pulled = JSON.parse(fs.readFileSync(out, "utf8"))
    expect(pulled.name).toBe("Pulled")
    expect(pulled.deviceId).toBe(FOUR_INCH)
    expect(pulled.screens[0].objects[0].properties.url).toBe("")
    expect(pulled.settings).toEqual({ gridSize: 20 })

    // A topic of one van: refused, the file left as it was.
    const theirs = structuredClone(project)
    theirs.screens[0].objects[1].properties.topic = "vanpi/relay1"
    theirs.topics = [{ topic: "vanpi/relay1" }]
    await request.post(`/api/projects/${encodeURIComponent(golden)}/versions`, { data: theirs })
    const refused = run()
    expect(refused.code).toBe(1)
    expect(refused.text).toContain("vanpi/relay1")
    expect(JSON.parse(fs.readFileSync(out, "utf8"))).toEqual(pulled)
  } finally {
    await request.delete(`/api/projects/${encodeURIComponent(golden)}`)
  }
})

// demo.schaltli.com (T7): the starter seeded beside «Camper» by
// deploy/demo/deploy.sh, which runs this with DEMO_SEED_DIR set.
test("written into a project store, the demo's «VanPi-Starter» reads back for the 4\"", async ({}, testInfo) => {
  const project = await buildStarterProject(new Uint8Array(fs.readFileSync(path.join(__dirname, "..", "public", "ddf", `${FOUR_INCH}.ddf.zip`))))
  expect(project.settings.deviceId).toBe(FOUR_INCH)
  expect((project.screens as any[]).map((s) => s.name)).toEqual(starter.screens.map((s: any) => s.name))
  const dir = process.env.DEMO_SEED_DIR || testInfo.outputPath("store")
  fs.rmSync(path.join(dir, "projects", STARTER_DEMO_NAME), { recursive: true, force: true })
  const store = createProjectStore(dir)
  await store.create(STARTER_DEMO_NAME, project as any)
  const back = await store.readNewest(STARTER_DEMO_NAME)
  expect(back.name).toBe(STARTER_DEMO_NAME)
  expect((back.project as any).screens.length).toBe(starter.screens.length)
})
