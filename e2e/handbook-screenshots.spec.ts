import { test, expect, type Page } from "@playwright/test"
import { styledFont, textScaleOf, type TextStyle } from "../lib/size-scale"
import { calculateTextObjectHeight } from "../lib/font-utils"
import mqtt from "mqtt"
import fs from "node:fs"
import path from "node:path"
import { TOPIC_PREFIX } from "../lib/topic-prefix"
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createBridgeLogic } = require("../integrations/vanpi/bridge-logic")
import { computeDdfHash } from "../lib/ddf-name"
import { themesFor } from "../lib/themes"
import { ASSETS as DEMO_ASSETS } from "../deploy/demo/camper-project"
import { pressDeploy, createProject, getMainCanvas, devicePoint, revealDevice, waitForDeviceGate, waitForEditorReady, carryUnderSnapTable, snapTableRect, deleteProject, loadProject, openManageScreens } from "./helpers"
import { buildCamperProject } from "../deploy/demo/camper-project"
import { buildEditableProjectZip } from "../lib/project-zip"
import JSZip from "jszip"

// The handbook's "Erste Schritte", walked through in the real designer: pick
// the 4.3B, put a tank, the battery, a light switch and a dimmer on the screen
// from building blocks, look at them in the live preview, and send the project
// to a board. Every step asserts what the handbook says happens there, so a
// change that breaks the walkthrough breaks this test (CLAUDE.md, "Handbook").
//
// The same run is what photographs the designer for the handbook: with
// HANDBOOK_SHOTS_DIR set (npm run screenshots, and the Pages workflow) the
// pictures land there, handbuch/public/bilder/ by default - never in git, the
// workflow makes them fresh for every publish. Without it they go to this
// test's own output directory, so an ordinary e2e run leaves nothing behind.
//
// The van is the local broker (npm run hil:broker) with the retained values the
// VanPi bridge would publish; the board is this test's own MQTT client,
// answering the way DeployManager does, like e2e/deploy-dialog.spec.ts.

const BROKER_URL = process.env.HIL_MQTT_WS_URL || "ws://localhost:9001"
const ROOT = path.join(__dirname, "..")
const DEVICE_ID = "waveshare-touch-lcd-4v3b"
const SCREEN = { width: 800, height: 480 }
// 1920, and the docked palette's column (docs/2026-11-06-palette.md).
const VIEWPORT_WIDTH = 2184
// Shaped like a real board's id (device id and a MAC), and no real board's.
const INSTANCE_ID = `${DEVICE_ID}-0a1b2c3d4e5f`

// The van's values, where the VanPi bridge publishes them, retained.
const STATE_PREFIX = `${TOPIC_PREFIX}/state/`
// The van as Pekaway answers the bridge, and what the bridge makes of it:
// its values under schaltli/state, and its things announced in Home
// Assistant's discovery format (block plan Task 9) - the bridge's own code,
// so the Block menu here is the one a van shows.
const PEKAWAY: Record<string, object> = {
  level: { level1: { state: 62, name: "Frischwasser" }, level2: { state: 15, name: "Abwasser" } },
  batt: { SoC: "87", Voltage: "13.2", AMPS: "-1.4" },
  relay: { Relay1: true, "Relay1 Name": "Licht" },
  dimmer: { dimmer1: { state: 40, name: "Leselicht", autooff: 0, offtime: null } },
}
const bridge = createBridgeLogic()
const VAN: Record<string, string> = Object.fromEntries(
  Object.entries(PEKAWAY).flatMap(([kind, answer]) =>
    bridge.flatten(kind, JSON.stringify(answer)).map((u: { topic: string; value: string }) => [u.topic, u.value]),
  ),
)
// By discovery topic without its `homeassistant/`: each test announces under
// a prefix of its own.
const VAN_CONFIGS: Record<string, object> = Object.fromEntries(
  [...Object.keys(PEKAWAY), "theme"].flatMap((kind) =>
    Object.entries(bridge.things(kind, JSON.stringify(PEKAWAY[kind] ?? {})) as Record<string, object>).map(([topic, config]) => [
      topic.replace(/^homeassistant\//, ""),
      config,
    ]),
  ),
)

/**
 * The van's values and the configs announcing them, retained; and how to
 * clear the configs again. The configs go under a discovery prefix of the
 * test's own, which the page is told to read: tests running side by side
 * would otherwise clear each other's Block menu.
 */
async function publishVan(client: mqtt.MqttClient, page: Page, testId: string): Promise<() => Promise<void>> {
  const prefix = `e2e-handbook-${testId}`
  await page.addInitScript(
    (p) => window.localStorage.setItem("schaltli-mqtt-connection", JSON.stringify({ discoveryPrefix: p })),
    prefix,
  )
  for (const [topic, value] of Object.entries(VAN)) await publish(client, topic, value)
  for (const [topic, config] of Object.entries(VAN_CONFIGS)) await publish(client, `${prefix}/${topic}`, JSON.stringify(config))
  return async () => {
    for (const topic of Object.keys(VAN_CONFIGS)) await publish(client, `${prefix}/${topic}`, "")
  }
}

function connect(clientId: string): Promise<mqtt.MqttClient> {
  return new Promise((resolve, reject) => {
    const client = mqtt.connect(BROKER_URL, { clientId, reconnectPeriod: 0 })
    client.once("connect", () => resolve(client))
    client.once("error", reject)
  })
}

function publish(client: mqtt.MqttClient, topic: string, payload: string, retain = true): Promise<void> {
  return new Promise((resolve, reject) =>
    client.publish(topic, payload, { qos: 1, retain }, (err) => (err ? reject(err) : resolve())),
  )
}

function shotsDir(testInfo: import("@playwright/test").TestInfo): string {
  const dir = process.env.HANDBOOK_SHOTS_DIR
    ? path.resolve(ROOT, process.env.HANDBOOK_SHOTS_DIR)
    : testInfo.outputPath("bilder")
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

// The edited screen's objects as they stand, from a download: a save would
// add a version to the history photographed at the end.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function screenObjects(page: Page): Promise<any[]> {
  await page.getByRole("button", { name: "File" }).click()
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Download Project" }).click()])
  const project = JSON.parse(await (await JSZip.loadAsync(fs.readFileSync(await download.path()))).file("project.json")!.async("string"))
  return project.screens.find((s: { isMaster?: boolean }) => !s.isMaster).objects
}

// A block's card on the screen, standing free or in a table (every block is
// a card since 2026-11-06, docs/2026-11-05-quick-blocks.md) - or a switch's
// Toggle Button, its own tile since 2026-11-11 (docs/2026-11-11-led-look.md).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const blockCards = (objects: any[]): any[] =>
  objects.flatMap((o) => (o.type === "table" ? o.children : [o])).filter((o) => (o.type === "free" && o.properties?.look === "card") || o.type === "toggle-button")

// The block in hand carried from low on the screen to `to` - where its
// middle hangs - with Alt held, so it snaps there (docs/2026-11-03-placing.md).
async function carryWithAlt(page: Page, to: { x: number; y: number }, screen: { width: number; height: number } = SCREEN) {
  const { box } = await getMainCanvas(page)
  const a = devicePoint(box, screen.width / 2, screen.height - 20, screen)
  const b = devicePoint(box, to.x, to.y, screen)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.keyboard.down("Alt")
  await page.mouse.move(b.x, b.y, { steps: 10 })
  await page.mouse.up()
  await page.keyboard.up("Alt")
}

// How tall `entry`'s card comes: placed once low on the screen, then undone.
// A card is carried by its middle, and snaps under another by its top edge.
async function cardHeight(page: Page, entry: string): Promise<number> {
  const before = blockCards(await screenObjects(page)).length
  await pressPrebuilt(page, entry)
  const { box } = await getMainCanvas(page)
  const at = devicePoint(box, SCREEN.width * 0.75, SCREEN.height - 60, SCREEN)
  await page.mouse.click(at.x, at.y)
  const cards = blockCards(await screenObjects(page))
  expect(cards).toHaveLength(before + 1)
  const height = cards.sort((a, b) => b.y - a.y)[0].height
  await page.keyboard.press("Control+z")
  await expect.poll(async () => blockCards(await screenObjects(page)).length).toBe(before)
  return height
}

// A row pressed on the palette's Prebuilt tab (docs/2026-11-05-quick-blocks.md,
// docs/2026-11-06-palette.md): the block in hand with its defaults, its row
// shown pressed.
async function pressPrebuilt(page: Page, entry: string) {
  await page.getByTestId("palette-tab-prebuilt").click()
  const tile = page.getByTestId("palette").getByRole("button", { name: entry, exact: true })
  await tile.click()
  await expect(tile).toHaveAttribute("data-armed", "true")
}

// A block from the Prebuilt tab, in its first look, and a click in the
// middle of `from` and `to` - the block lands there as its card, its middle
// at the click.
async function placeBlock(
  page: Page,
  entry: string,
  from: [number, number],
  to: [number, number],
  screen: { width: number; height: number } = SCREEN,
) {
  await pressPrebuilt(page, entry)
  const { box } = await getMainCanvas(page)
  const middle = devicePoint(box, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, screen)
  await page.mouse.click(middle.x, middle.y)
}

// A block suggests an icon from Iconify when an entry is picked
// (lib/icon-search.ts). These pictures do not go out to it: every search
// finds nothing, so what is photographed does not depend on the service or
// its ranking.
test.beforeEach(async ({ page }) => {
  await page.route("**/api/translate?**", (route) =>
    route.fulfill({ json: { translated: new URL(route.request().url()).searchParams.get("q") ?? "" } }),
  )
  await page.route("https://api.iconify.design/search**", (route) => route.fulfill({ json: { icons: [] } }))
})

test.describe("handbook: Erste Schritte", () => {
  // Wide enough that the 4.3B's 800 pixels and its frame fit the canvas at 100 %
  // beside the side panels - three since the Projects panel (2026-09-24, +240
  // px; at 1680 the tank landed beside the canvas); twice the pixels so labels
  // stay sharp when the handbook shows the picture at a third of its width.
  test.use({ viewport: { width: VIEWPORT_WIDTH, height: 1000 }, deviceScaleFactor: 2 })

  let van: mqtt.MqttClient
  let clearVan: () => Promise<void>
  let board: mqtt.MqttClient

  test.beforeEach(async ({ page }, testInfo) => {
    van = await connect(`e2e-handbook-van-${testInfo.testId}`)
    clearVan = await publishVan(van, page, testInfo.testId)

    // A 4.3B on the broker, announcing the DDF this designer already has, so
    // nothing needs fetching from it.
    board = await connect(INSTANCE_ID)
    const ddf = fs.readFileSync(path.join(ROOT, "public", "ddf", `${DEVICE_ID}.ddf.zip`))
    const release = JSON.parse(fs.readFileSync(path.join(ROOT, "firmware", "manifest.json"), "utf8")).release
    await publish(
      board,
      `${TOPIC_PREFIX}/${INSTANCE_ID}/hello`,
      JSON.stringify({
        deviceId: DEVICE_ID,
        firmwareVersion: release,
        firmwareBuild: release,
        systemGeneration: "1.5",
        ddfHash: computeDdfHash(new Uint8Array(ddf)),
        url: "http://192.0.2.1/ddf.zip",
      }),
    )
    await publish(board, `${TOPIC_PREFIX}/${INSTANCE_ID}/status`, "online")
  })

  test.afterEach(async () => {
    // The board goes; the van's values stay, as the bridge would leave them,
    // and its configs go, so no other test finds them in its Block menu.
    for (const leaf of ["hello", "status", "deploy"]) await publish(board, `${TOPIC_PREFIX}/${INSTANCE_ID}/${leaf}`, "")
    board.end(true)
    await clearVan()
    van.end(true)
  })

  test("from the device to a project on the board", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    const dir = shotsDir(testInfo)
    const shot = (name: string) => page.screenshot({ path: path.join(dir, `${name}.png`) })
    // A dialog on its own: legible at the handbook's column width, and without
    // the File menu, which stays open behind the Deploy dialog it holds.
    const dialogShot = (name: string) => page.getByRole("dialog").screenshot({ path: path.join(dir, `${name}.png`) })

    // 1. The start screen: every device the designer knows, whether or not
    //    one is on the desk.
    await page.goto("/")
    await waitForDeviceGate(page)
    const card = await revealDevice(page, DEVICE_ID, "curated")
    await expect(page.getByTestId("handbook-link")).toBeVisible()
    // Finding the card may have scrolled; the picture starts at the heading.
    await page.evaluate(() => window.scrollTo(0, 0))
    await shot("start")

    // 2. A double click and a name make the project, on a screen the 4.3B's
    //    size.
    await card.dblclick()
    await createProject(page)
    await waitForEditorReady(page)
    await expect(page.getByText(`${SCREEN.width} × ${SCREEN.height}`)).toBeVisible()
    await shot("editor")

    // 3. Building blocks: the menu lists what the van announces, then a tank.
    await page.getByTestId("palette-tab-prebuilt").click()
    for (const entry of ["Frischwasser", "Abwasser", "Batterie", "Licht", "Leselicht"]) {
      await expect(page.getByTestId("palette").getByRole("button", { name: entry, exact: true })).toBeVisible({ timeout: 15000 })
    }
    // The palette's Prebuilt tab, what the van announces, a search typed
    // (docs/2026-11-06-palette.md).
    await page.getByTestId("palette-search").fill("licht")
    await expect(page.getByTestId("palette-list-prebuilt").locator("[data-entry-id]")).toHaveCount(2)
    // Down to the rows found, not the empty column under them.
    {
      const pal = (await page.getByTestId("palette").boundingBox())!
      const last = (await page.getByTestId("palette-list-prebuilt").locator("[data-entry-id]").last().boundingBox())!
      await page.screenshot({ path: path.join(dir, "baustein-menue.png"), clip: { x: pal.x, y: pal.y, width: pal.width, height: last.y + last.height + 16 - pal.y } })
    }
    await page.getByTestId("palette-search").fill("")

    // The first, pressed: no options any more (the picture baustein-tank of
    // the dialog went with it, docs/2026-11-05-quick-blocks.md). A new screen
    // is free (docs/2026-10-03-free-screens.md): a tank read along is a card
    // across the screen (docs/2026-11-11-value-cards.md, decision 5).
    await pressPrebuilt(page, "Frischwasser")
    {
      const { box } = await getMainCanvas(page)
      const at = devicePoint(box, SCREEN.width / 2, 70, SCREEN)
      await page.mouse.click(at.x, at.y)
    }
    const [tank] = blockCards(await screenObjects(page))
    expect(tank.width).toBeGreaterThan(SCREEN.width * 0.9)

    // The battery under it, just as wide: a click under the tank.
    const batteryHeight = await cardHeight(page, "Batterie")
    {
      await pressPrebuilt(page, "Batterie")
      const { box } = await getMainCanvas(page)
      const at = devicePoint(box, SCREEN.width / 2, tank.y + tank.height + 8 + batteryHeight / 2, SCREEN)
      await page.mouse.click(at.x, at.y)
    }
    const battery = blockCards(await screenObjects(page)).sort((a, b) => b.y - a.y)[0]
    expect(battery.y).toBeGreaterThanOrEqual(tank.y + tank.height)
    expect(battery.width).toBeGreaterThan(SCREEN.width * 0.9)

    // The light under the battery, on the left half.
    const lightHeight = await cardHeight(page, "Licht")
    {
      await pressPrebuilt(page, "Licht")
      const { box } = await getMainCanvas(page)
      const at = devicePoint(box, SCREEN.width / 4, battery.y + battery.height + 8 + lightHeight / 2, SCREEN)
      await page.mouse.click(at.x, at.y)
    }
    const light = blockCards(await screenObjects(page)).sort((a, b) => b.y - a.y)[0]
    // The dimmer beside it, with Alt: its left edge 3 px right of the light's
    // right one - the two a table of two, side by side.
    await pressPrebuilt(page, "Leselicht")
    await carryWithAlt(page, { x: light.x + light.width + 3 + light.width / 2, y: light.y + light.height / 2 })
    {
      const tables = (await screenObjects(page)).filter((o) => o.type === "table")
      expect(tables).toHaveLength(1)
      expect(blockCards(tables[0].children)).toHaveLength(2)
      expect(blockCards(await screenObjects(page))).toHaveLength(4)
    }

    // Clicking beside the screen leaves nothing selected, for a clean picture.
    const { box } = await getMainCanvas(page)
    const beside = devicePoint(box, -40, SCREEN.height / 2, SCREEN)
    await page.mouse.click(beside.x, beside.y)
    await shot("screen-fertig")


    // For the designer chapter: a selected object and its properties - the
    // tank's bar, bound to the tank's level. The block arrived as a group
    // (lib/object-groups.ts) and the grid placed it; the object list reaches
    // the bar inside.
    // The newest object stands on top of the list: the tank's bar is the last.
    await page.locator('[data-object-id][title^="bar "]').last().click()
    await expect(page.locator("h3").first()).toContainText("Bar")
    await expect(page.getByText(`${STATE_PREFIX}tank/1/level`).first()).toBeVisible()
    await shot("eigenschaften")
    await page.mouse.click(beside.x, beside.y)

    // The project's topics, which the blocks registered by themselves.
    await page.getByRole("button", { name: "Settings", exact: true }).click()
    await expect(page.getByRole("dialog")).toContainText("Project Settings")
    await page.getByRole("dialog").getByRole("button", { name: "Topics", exact: true }).click()
    await expect(page.getByRole("dialog").getByText(`${STATE_PREFIX}tank/1/level`).first()).toBeVisible()
    await dialogShot("einstellungen-topics")
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)

    // 4. The preview, live: the van's own values, before any board shows them.
    await page.getByRole("button", { name: "Preview", exact: true }).click()
    await expect(page.getByText(/^Live from ws:\/\//)).toBeVisible({ timeout: 15000 })
    await expect(page.getByText(`${STATE_PREFIX}tank/1/level`).first()).toBeVisible()
    await shot("vorschau-live")
    // Simulation: the examples instead, and nothing published.
    await page.getByRole("button", { name: "Simulation", exact: true }).click()
    await expect(page.getByText(/^Simulation: examples and Mock Responses/)).toBeVisible()
    await shot("vorschau-simulation")
    await page.getByTestId("demo-mode-switch").getByRole("button", { name: "Designer" }).click()

    // 5. Deploy: the board is offered, up to date with the firmware.
    await page.getByRole("button", { name: "File" }).click()
    await page.getByRole("menuitem", { name: "Deploy to Device" }).click()
    const row = page.getByRole("button").filter({ hasText: INSTANCE_ID })
    await expect(row).toBeVisible({ timeout: 15000 })
    await row.click()
    // The board runs the firmware this designer ships, so Deploy has nothing
    // to update first - the state a freshly flashed board is in: one line.
    await expect(page.getByTestId("firmware-line")).toHaveText(/^Firmware fw-/, { timeout: 15000 })
    await dialogShot("deploy-dialog")

    // The trigger arrives on the board's own topic; it answers as a board does.
    const trigger = new Promise<{ deployId: string }>((resolve) => {
      board.on("message", (topic, payload) => {
        if (topic === `${TOPIC_PREFIX}/${INSTANCE_ID}/deploy` && payload.length > 0) resolve(JSON.parse(payload.toString()))
      })
    })
    board.subscribe(`${TOPIC_PREFIX}/${INSTANCE_ID}/deploy`)
    await pressDeploy(page)
    const { deployId } = await trigger
    for (const [state, extra] of [
      ["downloading", { percent: 100 }],
      ["verifying", {}],
      ["applying", {}],
      ["rebooting", {}],
    ] as const) {
      await publish(board, `${TOPIC_PREFIX}/${INSTANCE_ID}/deploy-status`, JSON.stringify({ deployId, state, ...extra }), false)
    }
    await expect(page.getByText(`${INSTANCE_ID}: Rebooting`)).toBeVisible({ timeout: 15000 })
    // Back after its restart, as a board announces itself again (#52).
    await publish(
      board,
      `${TOPIC_PREFIX}/${INSTANCE_ID}/hello`,
      JSON.stringify({ deviceId: DEVICE_ID, firmwareVersion: "x", systemGeneration: "1.5" }),
    )
    await expect(page.getByText(`${INSTANCE_ID}: Deploy successful`)).toBeVisible({ timeout: 15000 })
    await dialogShot("deploy-fertig")

    // 6. The deploy saved first; Version History shows that version, marked
    //    with the board it went to.
    await page.keyboard.press("Escape")
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await page.getByRole("button", { name: "File" }).click()
    await page.getByRole("menuitem", { name: "Version History" }).click()
    await expect(page.getByRole("dialog").getByRole("button", { name: "Restore" }).first()).toBeVisible({ timeout: 15000 })
    await dialogShot("versionen")
  })
})

// For the arranging page (objekte/anordnen.md): texts snapped one under the
// other with Alt, the next one carried under their table - its bottom line
// thick where it goes. Made with the Row tool until it went (2026-11-06,
// docs/2026-11-06-palette.md, decision 11).
test.describe("handbook: a text carried under a table", () => {
  test.use({ viewport: { width: VIEWPORT_WIDTH, height: 1000 }, deviceScaleFactor: 2 })

  test("the table's bottom line thick where the text goes", async ({ page }, testInfo) => {
    const dir = shotsDir(testInfo)
    await page.goto("/")
    await waitForDeviceGate(page)
    await (await revealDevice(page, DEVICE_ID, "curated")).dblclick()
    const name = await createProject(page)
    try {
      await waitForEditorReady(page)
      const text = page.getByTestId("palette").locator('[data-tool="text"]')
      await text.click()
      {
        const { box } = await getMainCanvas(page)
        const at = devicePoint(box, SCREEN.width / 2, 70, SCREEN)
        await page.mouse.click(at.x, at.y)
      }
      const [first] = await screenObjects(page)
      // The next text carried by its middle, its top edge 3 px under the
      // first's bottom: the two snap into a table.
      await text.click()
      await carryWithAlt(page, { x: first.x + first.width / 2, y: first.y + first.height + 3 + first.height / 2 })
      const table = await snapTableRect(page)
      await text.click()
      const { canvas, box } = await getMainCanvas(page)
      const from = devicePoint(box, SCREEN.width / 2, SCREEN.height - 40, SCREEN)
      const to = devicePoint(box, table.x + table.width / 2, table.y + table.height + 3 + first.height / 2, SCREEN)
      await page.mouse.move(from.x, from.y)
      // With Alt, as the handbook says (docs/2026-11-03-placing.md): the
      // picture shows the hint with the key pressed.
      await page.keyboard.down("Alt")
      await page.mouse.move(to.x, to.y, { steps: 10 })
      await expect(canvas).toHaveAttribute("data-place-hint", /"now":"New row"/)
      const corner = devicePoint(box, -20, -20, SCREEN)
      await page.screenshot({
        path: path.join(dir, "layout-linie.png"),
        clip: { x: corner.x, y: corner.y, width: SCREEN.width + 40, height: SCREEN.height + 40 },
      })
      await page.keyboard.up("Alt")
      await page.keyboard.press("Escape")
    } finally {
      await deleteProject(page, name)
    }
  })
})

// The same small van - a tank and the light - on each board, framed the way
// the designer frames it: the device pages show what shape and colour depth
// make of one screen. Built from building blocks, so this also holds that each
// board's toolbar offers them.
test.describe("handbook: the boards side by side", () => {
  test.use({ viewport: { width: 2000, height: 1200 }, deviceScaleFactor: 2 })

  const BOARDS: { id: string; screen: { width: number; height: number }; tank: [[number, number], [number, number]]; light: [[number, number], [number, number]] }[] = [
    { id: "waveshare-knob-1v8", screen: { width: 360, height: 360 }, tank: [[50, 100], [310, 170]], light: [[70, 210], [290, 260]] },
    { id: "waveshare-touch-lcd-4v3b", screen: { width: 800, height: 480 }, tank: [[60, 60], [740, 170]], light: [[60, 280], [500, 360]] },
    { id: "waveshare-touch-lcd-4", screen: { width: 480, height: 480 }, tank: [[60, 60], [420, 170]], light: [[60, 280], [420, 360]] },
    { id: "waveshare-touch-lcd-7", screen: { width: 800, height: 480 }, tank: [[60, 60], [740, 170]], light: [[60, 280], [500, 360]] },
    { id: "lilygo-t-encoder-pro", screen: { width: 390, height: 390 }, tank: [[55, 110], [335, 185]], light: [[75, 225], [315, 285]] },
    { id: "m5stack-papers3", screen: { width: 960, height: 540 }, tank: [[60, 60], [900, 190]], light: [[60, 320], [600, 410]] },
  ]

  let van: mqtt.MqttClient
  let clearVan: () => Promise<void>

  test.beforeEach(async ({ page }, testInfo) => {
    van = await connect(`e2e-handbook-boards-${testInfo.testId}`)
    clearVan = await publishVan(van, page, testInfo.testId)
  })

  test.afterEach(async () => {
    await clearVan()
    van.end(true)
  })

  for (const board of BOARDS) {
    test(`the van on ${board.id}`, async ({ page }, testInfo) => {
      test.setTimeout(120_000)
      const dir = shotsDir(testInfo)

      await page.goto("/")
      await waitForDeviceGate(page)
      await (await revealDevice(page, board.id, "curated")).dblclick()
      await createProject(page)
      await waitForEditorReady(page)
      await expect(page.getByText(`${board.screen.width} × ${board.screen.height}`)).toBeVisible()

      await placeBlock(page, "Frischwasser", board.tank[0], board.tank[1], board.screen)
      await placeBlock(page, "Licht", board.light[0], board.light[1], board.screen)

      const { box } = await getMainCanvas(page)
      const beside = devicePoint(box, -60, board.screen.height / 2, board.screen)
      await page.mouse.click(beside.x, beside.y)

      if (board.id === "waveshare-knob-1v8") {
        // The ring's right turn, clicked on the device drawing: its row in the
        // screen's panel, lit, for the page on hardware buttons. A point deep
        // inside the arrow, as e2e/hardware-button-canvas-clicks.spec.ts found
        // it; the drawing area (<rect id="screen">) starts at 90,90.
        const at = { x: box.x + box.width / 2 - 180 + (523 - 90), y: box.y + box.height / 2 - 180 + (115 - 90) }
        await page.mouse.click(at.x, at.y)
        await expect(page.locator("#button-1-actionType")).toBeFocused()
        await page.waitForTimeout(300)
        await page.screenshot({ path: path.join(dir, "taste-knob.png") })
        await page.mouse.click(beside.x, beside.y)

        // The same buttons in the screen's own panel, each with its list right
        // there (2026-10-07): the ring pages through the screens.
        await page.getByLabel("Rotate Right").selectOption("next-screen")
        await page.getByLabel("Rotate Left").selectOption("previous-screen")
        await page.locator("#button-1-actionType").locator("xpath=ancestor::section[1]").screenshot({ path: path.join(dir, "tasten-screen.png") })
        expect(fs.existsSync(path.join(dir, "tasten-screen.png"))).toBe(true)
      }

      // The device pages' pictures come from "the homepage showcase" below,
      // cut out of the canvas with each board's new frame; this walk still holds
      // that each board's toolbar offers the building blocks.
    })
  }
})

// The homepage's pictures: the same small van, finished, on three boards, as
// the designer draws it with each board's frame - and the 4.3B once in every
// theme, light and dark (handbuch/index.md, 2026-09-28: "im Moment ist es etwas
// textlastig, von der schönen Oberfläche die man bauen kann, sieht man
// nichts"). Rendered here rather than drawn, so the homepage shows what the
// designer and the boards really show, and changes with them.
//
// Each project is written straight to the project store and opened, so the
// pictures do not depend on the building blocks' own layout. The frames are cut
// out of the canvas's grey in the browser - flood-filled from the corners, the
// knob's round body masked so its two arrows stay behind - and saved as WebP.
test.describe("handbook: the homepage showcase", () => {
  test.use({ viewport: { width: 2200, height: 1400 }, deviceScaleFactor: 2 })

  const S = STATE_PREFIX
  const C = S.replace("/state/", "/cmnd/")
  const LIN = (lo: number, hi: number) => [
    { value: lo, barSizePercent: 0 },
    { value: hi, barSizePercent: 100 },
  ]

  // The van moving along: what the hero steps through, one picture per step.
  const STATES: Record<string, string>[] = [
    { "tank/1/level": "62", "tank/2/level": "18", "battery/soc": "87", "dimmer/1/level": "40", "relay/1/power": "on", "relay/2/power": "off", "relay/3/power": "on", "heater/temp": "19.5", "heater/setpoint": "21" },
    { "tank/1/level": "61", "tank/2/level": "19", "battery/soc": "86", "dimmer/1/level": "55", "relay/1/power": "on", "relay/2/power": "off", "relay/3/power": "on", "heater/temp": "20", "heater/setpoint": "21" },
    { "tank/1/level": "59", "tank/2/level": "21", "battery/soc": "85", "dimmer/1/level": "70", "relay/1/power": "on", "relay/2/power": "on", "relay/3/power": "on", "heater/temp": "20.5", "heater/setpoint": "21" },
    { "tank/1/level": "56", "tank/2/level": "24", "battery/soc": "84", "dimmer/1/level": "70", "relay/1/power": "off", "relay/2/power": "on", "relay/3/power": "on", "heater/temp": "21", "heater/setpoint": "22.5" },
    { "tank/1/level": "55", "tank/2/level": "25", "battery/soc": "84", "dimmer/1/level": "45", "relay/1/power": "off", "relay/2/power": "off", "relay/3/power": "off", "heater/temp": "21.5", "heater/setpoint": "22.5" },
    { "tank/1/level": "55", "tank/2/level": "25", "battery/soc": "86", "dimmer/1/level": "25", "relay/1/power": "on", "relay/2/power": "off", "relay/3/power": "off", "heater/temp": "22", "heater/setpoint": "22.5" },
  ]

  type Obj = { type: string; x: number; y: number; width: number; height: number; properties: Record<string, unknown> }
  type Font = (px: number) => string

  const text = (f: Font, x: number, y: number, w: number, h: number, t: string, size: number, color = "text"): Obj => ({
    type: "text", x, y, width: w, height: h,
    properties: { text: t, fontId: f(size), color, textAlign: "left", backgroundColor: "transparent", borderColor: "transparent" },
  })
  const onOff = (f: Font, leaf: string, size: number) => ({
    topic: S + leaf,
    writeTopic: C + leaf,
    states: [
      { id: "off", label: "Aus", readValue: "off", writeValue: "off", showAsOn: false },
      { id: "on", label: "An", readValue: "on", writeValue: "on", showAsOn: true },
    ],
    switchStyle: "filled",
    switchColor: "accent",
    fontId: f(size),
  })
  const heater = (f: Font, size: number, thickness: number) => ({
    topic: S + "heater/temp", setpointTopic: S + "heater/setpoint", writeTopic: C + "heater/setpoint", step: 0.5,
    calibrationPoints: LIN(10, 30), minAngle: 225, maxAngle: 135, direction: "cw", thickness,
    displayValue: "value", fillColor: "accent", textColor: "text", fontId: f(size),
  })
  const level = (f: Font, leaf: string, size: number, thickness: number) => ({
    topic: S + leaf, displayValue: "percentage", fillColor: "accent", thickness, textColor: "text", fontId: f(size),
  })
  // A bar with its name as a text above it, the two sharing the rectangle
  // given: a Bar has no name of its own since 2026-09-29.
  const named = (
    f: Font, type: "bar" | "slider", x: number, y: number, w: number, h: number,
    leaf: string, label: string, size: number, thickness: number, extra: Record<string, unknown> = {},
  ): Obj[] => {
    const lineH = Math.round(size * 1.3)
    return [
      text(f, x, y, w, lineH, label, size),
      { type, x, y: y + lineH + 1, width: w, height: h - lineH - 1, properties: { ...level(f, leaf, size, thickness), ...extra } },
    ]
  }

  const cockpit = (f: Font): Obj[] => [
    text(f, 32, 22, 300, 36, "Cockpit", 24),
    text(f, 520, 26, 250, 30, "Samstag, 14:32", 18, "textMuted"),
    ...named(f, "bar", 32, 78, 360, 52, "tank/1/level", "Frischwasser", 18, 16),
    ...named(f, "bar", 32, 146, 360, 52, "tank/2/level", "Abwasser", 18, 16),
    ...named(f, "slider", 32, 222, 360, 60, "dimmer/1/level", "Leselicht", 18, 20, { writeTopic: C + "dimmer/1", step: 5 }),
    { type: "switch", x: 32, y: 330, width: 150, height: 60, properties: onOff(f, "relay/1/power", 18) },
    { type: "switch", x: 290, y: 330, width: 150, height: 60, properties: onOff(f, "relay/2/power", 18) },
    { type: "switch", x: 548, y: 330, width: 150, height: 60, properties: onOff(f, "relay/3/power", 18) },
    text(f, 36, 400, 200, 30, "Licht", 18, "textMuted"),
    text(f, 294, 400, 200, 30, "Wasserpumpe", 18, "textMuted"),
    text(f, 552, 400, 200, 30, "Boiler", 18, "textMuted"),
    { type: "gauge", x: 430, y: 78, width: 150, height: 150, properties: { topic: S + "battery/soc", minAngle: 225, maxAngle: 135, direction: "cw", thickness: 14, displayValue: "percentage", fillColor: "accent", textColor: "text", fontId: f(24) } },
    text(f, 470, 232, 120, 28, "Batterie", 18, "textMuted"),
    { type: "dial", x: 600, y: 78, width: 170, height: 170, properties: heater(f, 24, 14) },
    text(f, 648, 252, 120, 28, "Heizung", 18, "textMuted"),
  ]
  const knob = (f: Font): Obj[] => [
    { type: "dial", x: 30, y: 30, width: 300, height: 300, properties: heater(f, 35, 22) },
    text(f, 130, 250, 110, 30, "Heizung", 18, "textMuted"),
  ]
  const paper = (f: Font): Obj[] => [
    text(f, 48, 36, 400, 44, "Vorräte", 35),
    ...named(f, "bar", 48, 110, 520, 70, "tank/1/level", "Frischwasser", 24, 24),
    ...named(f, "bar", 48, 210, 520, 70, "tank/2/level", "Abwasser", 24, 24),
    { type: "gauge", x: 640, y: 100, width: 240, height: 240, properties: { topic: S + "battery/soc", minAngle: 225, maxAngle: 135, direction: "cw", thickness: 20, displayValue: "percentage", fillColor: "accent", textColor: "text", fontId: f(35) } },
    text(f, 710, 350, 160, 36, "Batterie", 24, "textMuted"),
    { type: "switch", x: 48, y: 330, width: 200, height: 76, properties: onOff(f, "relay/1/power", 24) },
    text(f, 270, 350, 200, 36, "Licht", 24, "textMuted"),
  ]

  // The device pages' picture: one small screen - a tank and the light - the
  // same on every board, so the pages can show what shape and colour depth
  // make of it.
  const compare: Record<string, (f: Font) => Obj[]> = {
    "waveshare-knob-1v8": (f) => [
      ...named(f, "bar", 50, 110, 260, 56, "tank/1/level", "Frischwasser", 18, 16),
      text(f, 70, 222, 90, 30, "Licht", 18),
      { type: "switch", x: 160, y: 208, width: 130, height: 56, properties: onOff(f, "relay/1/power", 18) },
    ],
    "waveshare-touch-lcd-4v3b": (f) => [
      ...named(f, "bar", 60, 70, 680, 64, "tank/1/level", "Frischwasser", 24, 20),
      text(f, 60, 300, 140, 36, "Licht", 24),
      { type: "switch", x: 200, y: 286, width: 170, height: 64, properties: onOff(f, "relay/1/power", 24) },
    ],
    // The 4.3B's, on a screen as wide as it is tall.
    "waveshare-touch-lcd-4": (f) => [
      ...named(f, "bar", 60, 70, 360, 64, "tank/1/level", "Frischwasser", 24, 20),
      text(f, 60, 300, 140, 36, "Licht", 24),
      { type: "switch", x: 200, y: 286, width: 170, height: 64, properties: onOff(f, "relay/1/power", 24) },
    ],
    // The 4.3B's pixels, on the 7"'s larger glass.
    "waveshare-touch-lcd-7": (f) => [
      ...named(f, "bar", 60, 70, 680, 64, "tank/1/level", "Frischwasser", 24, 20),
      text(f, 60, 300, 140, 36, "Licht", 24),
      { type: "switch", x: 200, y: 286, width: 170, height: 64, properties: onOff(f, "relay/1/power", 24) },
    ],
    // The knob's, on a smaller glass with more pixels per millimetre: the
    // same picture at the same size in millimetres.
    "lilygo-t-encoder-pro": (f) => [
      ...named(f, "bar", 54, 112, 282, 62, "tank/1/level", "Frischwasser", 27, 22),
      text(f, 70, 232, 110, 40, "Licht", 27),
      { type: "switch", x: 180, y: 220, width: 140, height: 62, properties: onOff(f, "relay/1/power", 27) },
    ],
    "m5stack-papers3": (f) => [
      ...named(f, "bar", 60, 70, 840, 80, "tank/1/level", "Frischwasser", 35, 24),
      text(f, 60, 340, 160, 44, "Licht", 35),
      { type: "switch", x: 240, y: 322, width: 210, height: 76, properties: onOff(f, "relay/1/power", 35) },
    ],
  }

  const THEME_IDS = ["lavender", "schaltli", "slate", "forest", "ocean", "amber", "terracotta", "garden"]
  const BOARDS = [
    // The hero: every step of the van, in the theme each board is shown in.
    { id: "waveshare-touch-lcd-4v3b", slug: "4v3b", screen: { width: 800, height: 480 }, build: cockpit, width: 1100, hero: { theme: "garden", variant: "dark" }, themes: true, round: false },
    { id: "waveshare-knob-1v8", slug: "knob", screen: { width: 360, height: 360 }, build: knob, width: 640, hero: { theme: "ocean", variant: "dark" }, themes: false, round: true },
    { id: "m5stack-papers3", slug: "papers3", screen: { width: 960, height: 540 }, build: paper, width: 1000, hero: { theme: "slate", variant: "light" }, themes: false, round: false },
    // Not on the homepage (HomeShowcase.vue shows three boards): only its
    // device page's picture.
    { id: "waveshare-touch-lcd-4", slug: "ws4", screen: { width: 480, height: 480 }, build: compare["waveshare-touch-lcd-4"], width: 700, hero: null, themes: false, round: false },
    { id: "waveshare-touch-lcd-7", slug: "ws7", screen: { width: 800, height: 480 }, build: compare["waveshare-touch-lcd-7"], width: 1100, hero: null, themes: false, round: false,
      // Its glass, to scale, is a little wider than the canvas leaves at the
      // others' viewport, which would cut its edges off.
      viewport: { width: 2600, height: 1400 } },
    { id: "lilygo-t-encoder-pro", slug: "tenc", screen: { width: 390, height: 390 }, build: compare["lilygo-t-encoder-pro"], width: 640, hero: null, themes: false, round: true },
  ]

  // Cuts the frame out of the canvas's grey and saves it as WebP, in the page.
  async function cutOut(page: Page, png: Buffer, width: number, round: boolean): Promise<Buffer> {
    const dataUrl = await page.evaluate(
      async ({ src, width, round }) => {
        const img = new Image()
        img.src = src
        await img.decode()
        const c = document.createElement("canvas")
        c.width = img.width
        c.height = img.height
        const ctx = c.getContext("2d")!
        ctx.drawImage(img, 0, 0)
        const data = ctx.getImageData(0, 0, c.width, c.height)
        const px = data.data
        const w = c.width
        const h = c.height
        const bg = [px[0], px[1], px[2]]
        const near = (i: number) => Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2]) <= 12
        const seen = new Uint8Array(w * h)
        const stack = [0, w - 1, (h - 1) * w, h * w - 1]
        while (stack.length) {
          const p = stack.pop()!
          if (seen[p]) continue
          seen[p] = 1
          if (!near(p * 4)) continue
          px[p * 4 + 3] = 0
          const x = p % w
          if (x > 0) stack.push(p - 1)
          if (x < w - 1) stack.push(p + 1)
          if (p >= w) stack.push(p - w)
          if (p < w * (h - 1)) stack.push(p + w)
        }
        if (round) {
          // The body's radius, read straight down from the centre, where
          // nothing but the body is.
          const cx = Math.floor(w / 2)
          const cy = Math.floor(h / 2)
          let r = 0
          for (let y = cy; y < h; y++) if (px[(y * w + cx) * 4 + 3] !== 0) r = y - cy
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
              const i = (y * w + x) * 4 + 3
              if (d > r + 1) px[i] = 0
              else if (d > r) px[i] = Math.round(px[i] * (r + 1 - d))
            }
          }
        }
        ctx.putImageData(data, 0, 0)
        // Tight around what is left.
        let x0 = w, y0 = h, x1 = 0, y1 = 0
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (px[(y * w + x) * 4 + 3] === 0) continue
            if (x < x0) x0 = x
            if (x > x1) x1 = x
            if (y < y0) y0 = y
            if (y > y1) y1 = y
          }
        }
        const out = document.createElement("canvas")
        out.width = width
        out.height = Math.round(((y1 - y0 + 1) * width) / (x1 - x0 + 1))
        const octx = out.getContext("2d")!
        octx.imageSmoothingQuality = "high"
        octx.drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, 0, out.width, out.height)
        return out.toDataURL("image/webp", 0.86)
      },
      { src: `data:image/png;base64,${png.toString("base64")}`, width, round },
    )
    expect(dataUrl.startsWith("data:image/webp")).toBe(true)
    return Buffer.from(dataUrl.split(",")[1], "base64")
  }

  for (const board of BOARDS) {
    test(`the homepage's ${board.slug}`, async ({ page }, testInfo) => {
      test.setTimeout(600_000)
      const dir = shotsDir(testInfo)
      if ("viewport" in board && board.viewport) await page.setViewportSize(board.viewport)

      // A project the designer makes for this board: its fonts, frame and DDF.
      await page.goto("/")
      await waitForDeviceGate(page)
      await (await revealDevice(page, board.id, "curated")).dblclick()
      const base = `handbook showcase ${board.slug} ${Date.now().toString(36)}`
      await createProject(page, base)
      await waitForEditorReady(page)
      await page.keyboard.press("Control+s")
      let template: any
      await expect(async () => {
        const res = await page.request.get(`/api/projects/${encodeURIComponent(base)}`)
        expect(res.status()).toBe(200)
        template = (await res.json()).project
      }).toPass({ timeout: 20000 })

      const fonts: { id: string; size: number }[] = template.fonts
      const regular = fonts.filter((ft) => !/B\d\d/.test(ft.id))
      const f: Font = (px) => regular.reduce((a, b) => (Math.abs(b.size - px) < Math.abs(a.size - px) ? b : a)).id
      const master = template.screens.find((s: any) => s.isMaster)
      const screen = template.screens.find((s: any) => !s.isMaster)
      const place = (objects: Obj[]) => objects.map((o, i) => ({ ...o, id: `obj-${i + 1}`, zIndex: i }))
      delete screen.themeId

      const photograph = async (
        name: string,
        values: Record<string, string>,
        theme: string,
        variant: string,
        objects: Obj[] = board.build(f),
      ) => {
        screen.objects = place(objects)
        master.themeId = theme
        template.topics = Object.entries(values).map(([leaf, v]) => ({ topic: S + leaf, examples: [v] }))
        const project = `${base} ${name}`
        expect((await page.request.post("/api/projects", { data: { name: project, project: template } })).status()).toBe(201)
        try {
          await page.goto(`/projects/${encodeURIComponent(project)}`)
          await waitForEditorReady(page)
          const dark = page.getByRole("switch", { name: "Dark" })
          if (await dark.isEnabled()) {
            if (((await dark.getAttribute("aria-checked")) === "true") !== (variant === "dark")) await dark.click()
          }
          // The objects' own values, drawn: the dial's number shows the setpoint.
          await expect(page.getByRole("switch", { name: "Dark" })).toBeVisible()
          await page.waitForTimeout(600)
          const { box } = await getMainCanvas(page)
          const margin = 120
          const cx = box.x + box.width / 2
          const cy = box.y + box.height / 2
          const png = await page.screenshot({
            clip: {
              x: cx - board.screen.width / 2 - margin,
              y: cy - board.screen.height / 2 - margin,
              width: board.screen.width + 2 * margin,
              height: board.screen.height + 2 * margin,
            },
          })
          fs.writeFileSync(path.join(dir, `${name}.webp`), await cutOut(page, png, board.width, board.round))
        } finally {
          await deleteProject(page, project)
        }
      }

      try {
        const hero = board.hero
        if (hero) {
          for (let i = 0; i < STATES.length; i++) {
            await photograph(`start-${board.slug}-${i + 1}`, STATES[i], hero.theme, hero.variant)
          }
        }
        // A new project's own theme, light: what anyone sees first.
        await photograph(`geraet-${board.id}`, STATES[0], "lavender", "light", compare[board.id](f))
        if (board.themes) {
          // What the switcher on the homepage offers: each theme's name and the
          // two ends of its gradient, straight from the designer's themes.
          // The colour themes: the homepage shows the 4.3B, an LCD.
          expect(themesFor("24bit").map((t) => t.id)).toEqual(THEME_IDS)
          fs.writeFileSync(
            path.join(dir, "themes.json"),
            JSON.stringify(
              themesFor("24bit").map((t) => ({ id: t.id, name: t.name, light: [t.light.accent, t.light.accentEnd], dark: [t.dark.accent, t.dark.accentEnd] })),
            ),
          )
          for (const theme of THEME_IDS) {
            for (const variant of ["light", "dark"]) await photograph(`theme-${theme}-${variant}`, STATES[0], theme, variant)
          }
        }
      } finally {
        await deleteProject(page, base)
      }
      if (board.hero) for (let i = 1; i <= STATES.length; i++) expect(fs.existsSync(path.join(dir, `start-${board.slug}-${i}.webp`))).toBe(true)
      expect(fs.existsSync(path.join(dir, `geraet-${board.id}.webp`))).toBe(true)
    })
  }

  // The energy diagram's pictures (objekte/anzeigen#energiediagramm): one
  // moment of a van with two solar chargers and two batteries, as a Flow and
  // as a Sankey - the handbook says the nodes are free, this shows it. Noon:
  // 280 + 90 W in, the batteries take 180 and 90, the fridge 45, the rest 55.
  test("the energy diagram, Flow and Sankey", async ({ page }, testInfo) => {
    test.setTimeout(300_000)
    const dir = shotsDir(testInfo)
    const board = BOARDS[0]

    await page.goto("/")
    await waitForDeviceGate(page)
    await (await revealDevice(page, board.id, "curated")).dblclick()
    const base = `handbook energy ${Date.now().toString(36)}`
    await createProject(page, base)
    await waitForEditorReady(page)
    await page.keyboard.press("Control+s")
    let template: any
    await expect(async () => {
      const res = await page.request.get(`/api/projects/${encodeURIComponent(base)}`)
      expect(res.status()).toBe(200)
      template = (await res.json()).project
    }).toPass({ timeout: 20000 })
    const fonts: { id: string; size: number }[] = template.fonts
    const regular = fonts.filter((ft) => !/B\d\d/.test(ft.id))
    const f: Font = (px) => regular.reduce((a, b) => (Math.abs(b.size - px) < Math.abs(a.size - px) ? b : a)).id
    const screen = template.screens.find((s: any) => !s.isMaster)
    const icons = ["icon-sun", "icon-battery", "icon-load"]
    template.assets = [...(template.assets ?? []), ...DEMO_ASSETS.filter((a) => icons.includes(a.id))]

    const values: Record<string, string> = {
      "van/pv/dach/watts": "280",
      "van/pv/tasche/watts": "90",
      "van/batterie/1/watts": "180",
      "van/batterie/1/soc": "64",
      "van/batterie/2/watts": "90",
      "van/batterie/2/soc": "82",
      "van/kuehlschrank/watts": "45",
    }
    template.topics = Object.entries(values).map(([topic, v]) => ({ topic, examples: [v] }))
    const box = { width: 760, height: 440 }
    const at = (fx: number, fy: number) => ({ x: Math.round(box.width * fx), y: Math.round(box.height * fy) })
    const WATTS = [{ text: "{watts} W" }]
    const nodes = [
      { id: "bus", role: "bus", name: "12 V", ...at(0.5, 0.42) },
      { id: "dach", role: "source", name: "PV Dach", iconAssetId: "icon-sun", colorRole: "energySun", topic: "van/pv/dach/watts", lines: WATTS, ...at(0.13, 0.16) },
      { id: "tasche", role: "source", name: "Solartasche", iconAssetId: "icon-sun", colorRole: "energySun", topic: "van/pv/tasche/watts", lines: WATTS, ...at(0.13, 0.66) },
      { id: "bat1", role: "storage", name: "Batterie 1", iconAssetId: "icon-battery", colorRole: "energyCharge", topic: "van/batterie/1/watts", chargeTopic: "van/batterie/1/soc", lines: WATTS, ...at(0.38, 0.8) },
      { id: "bat2", role: "storage", name: "Batterie 2", iconAssetId: "icon-battery", colorRole: "energyCharge", topic: "van/batterie/2/watts", chargeTopic: "van/batterie/2/soc", lines: WATTS, ...at(0.64, 0.8) },
      { id: "kuehlschrank", role: "sink", name: "Kühlschrank", iconAssetId: "icon-load", colorRole: "energyLoad", topic: "van/kuehlschrank/watts", lines: WATTS, ...at(0.87, 0.16) },
      { id: "rest", role: "rest", name: "Verbraucher", iconAssetId: "icon-load", colorRole: "energyLoad", lines: WATTS, ...at(0.87, 0.66) },
    ]

    try {
      for (const mode of ["flow", "sankey"] as const) {
        screen.objects = [{
          id: "obj-1", type: "energy-diagram", x: 20, y: 20, ...box, zIndex: 0,
          properties: { mode, motion: false, fullScale: 500, fontId: f(16), valueFontId: f(22), nodes },
        }]
        const project = `${base} ${mode}`
        expect((await page.request.post("/api/projects", { data: { name: project, project: template } })).status()).toBe(201)
        try {
          await page.goto(`/projects/${encodeURIComponent(project)}`)
          await waitForEditorReady(page)
          await page.waitForTimeout(600)
          const { box: canvas } = await getMainCanvas(page)
          const margin = 120
          const png = await page.screenshot({
            clip: {
              x: canvas.x + canvas.width / 2 - board.screen.width / 2 - margin,
              y: canvas.y + canvas.height / 2 - board.screen.height / 2 - margin,
              width: board.screen.width + 2 * margin,
              height: board.screen.height + 2 * margin,
            },
          })
          fs.writeFileSync(path.join(dir, `energie-${mode}.webp`), await cutOut(page, png, board.width, false))
        } finally {
          await deleteProject(page, project)
        }
      }
    } finally {
      await deleteProject(page, base)
    }
    for (const mode of ["flow", "sankey"]) expect(fs.existsSync(path.join(dir, `energie-${mode}.webp`)), mode).toBe(true)
  })

  // The Stile section's picture: four of the sizes in the typography Technic
  // on the 4.3B, laid out in styles only - the designer picks the fonts once
  // Technic is chosen on the master.
  test("the typography Technic", async ({ page }, testInfo) => {
    test.setTimeout(300_000)
    const dir = shotsDir(testInfo)
    const board = BOARDS[0]

    await page.goto("/")
    await waitForDeviceGate(page)
    await (await revealDevice(page, board.id, "curated")).dblclick()
    const base = `handbook typography ${Date.now().toString(36)}`
    await createProject(page, base)
    await waitForEditorReady(page)
    await page.keyboard.press("Control+s")
    let template: any
    await expect(async () => {
      const res = await page.request.get(`/api/projects/${encodeURIComponent(base)}`)
      expect(res.status()).toBe(200)
      template = (await res.json()).project
    }).toPass({ timeout: 20000 })
    const screen = template.screens.find((s: any) => !s.isMaster)
    expect((template.settings.typographies ?? []).map((t: { name: string }) => t.name)).toContain("Technic")
    // Chosen on the master, as the handbook says; the screen inherits it.
    delete screen.typography

    const lines: [string, string, number][] = [
      ["standard", "Standard: Samstag, 14:32", 40],
      ["xl", "XL: Frischwasser", 90],
      ["xxl", "XXL: Wohnraum", 150],
      ["huge", "21.5", 230],
    ]
    screen.objects = lines.map(([style, t, y], i) => ({
      id: `obj-${i + 1}`, type: "text", x: 60, y, width: 680, height: 20, zIndex: i,
      properties: { text: t, textStyle: style, textBold: false, color: "text", textAlign: "left", backgroundColor: "transparent", borderColor: "transparent" },
    }))
    const project = `${base} technic`
    expect((await page.request.post("/api/projects", { data: { name: project, project: template } })).status()).toBe(201)
    try {
      await page.goto(`/projects/${encodeURIComponent(project)}`)
      await waitForEditorReady(page)
      // Chosen the way a user does, on the master: the select resolves the
      // styled text of every screen inheriting it.
      await page.locator("[data-screen-id]").filter({ hasText: "Master 1" }).click()
      await page.locator("#typography").selectOption("Technic")
      await page.locator("[data-screen-id]").filter({ hasText: "Screen 1" }).click()
      await page.waitForTimeout(600)
      const { box } = await getMainCanvas(page)
      const margin = 120
      const png = await page.screenshot({
        clip: {
          x: box.x + box.width / 2 - board.screen.width / 2 - margin,
          y: box.y + box.height / 2 - board.screen.height / 2 - margin,
          width: board.screen.width + 2 * margin,
          height: board.screen.height + 2 * margin,
        },
      })
      fs.writeFileSync(path.join(dir, "typografie-technic.webp"), await cutOut(page, png, board.width, false))
    } finally {
      await deleteProject(page, project)
      await deleteProject(page, base)
    }
  })
})

// The page «Schriftgrössen» (docs/2026-11-04-text-sizes-and-colours.md): a
// card on the 4" with one text in each of the seven sizes, as CamperUI's
// home card has them, and beside each a callout naming its size - drawn
// into the picture here, so it is made anew with every change.
test.describe("handbook: the seven text sizes", () => {
  test.use({ viewport: { width: 2000, height: 1200 }, deviceScaleFactor: 2 })

  test("a card in the seven sizes, with callouts", async ({ page }, testInfo) => {
    test.setTimeout(300_000)
    const dir = shotsDir(testInfo)
    const screenSize = { width: 480, height: 480 }
    await page.goto("/")
    await waitForDeviceGate(page)
    await (await revealDevice(page, "waveshare-touch-lcd-4", "curated")).dblclick()
    const base = `handbook sizes ${Date.now().toString(36)}`
    await createProject(page, base)
    await waitForEditorReady(page)
    await page.keyboard.press("Control+s")
    let template: any
    await expect(async () => {
      const res = await page.request.get(`/api/projects/${encodeURIComponent(base)}`)
      expect(res.status()).toBe(200)
      template = (await res.json()).project
    }).toPass({ timeout: 20000 })
    const screen = template.screens.find((s: any) => !s.isMaster)
    // Top to bottom, each line a size; y is where it stands on the 4".
    const lines: [string, string, string, number][] = [
      ["large", "Large", "Batterie 92 %", 66],
      ["xxl", "XXL", "261.5 W", 96],
      ["standard", "Standard", "13.5 V   19.3 A", 138],
      ["mini", "Mini", "Starter 14.1 V", 166],
      ["xl", "XL", "22.4 °C", 204],
      ["micro", "Micro", "Max 22.8 · Min 22.6", 236],
      ["huge", "Huge", "68 %", 276],
    ]
    // Each in the font its size resolves to on the 4", as the editor sets it.
    const scale = textScaleOf(template.settings)!
    screen.objects = [
      { id: "card", type: "box", x: 40, y: 50, width: 400, height: 280, zIndex: 0, properties: { fillColor: "panel", strokeColor: "outline", strokeWidth: 1, cornerRadius: 13 } },
      ...lines.map(([size, , t, y], i) => {
        const styled = styledFont(size as TextStyle, false, scale, template.fonts)!
        return {
          id: `obj-${i + 1}`, type: "text", x: 64, y, width: 360, height: calculateTextObjectHeight(styled.fontSize), zIndex: i + 1,
          properties: { text: t, ...styled, color: size === "xxl" || size === "huge" ? "accent" : size === "mini" || size === "micro" ? "textMuted" : "text", textAlign: "left", backgroundColor: "transparent", borderColor: "transparent" },
        }
      }),
    ]
    const project = `${base} sizes`
    expect((await page.request.post("/api/projects", { data: { name: project, project: template } })).status()).toBe(201)
    try {
      await page.goto(`/projects/${encodeURIComponent(project)}`)
      await waitForEditorReady(page)
      await page.keyboard.press("Escape")
      await page.waitForTimeout(600)
      const { box } = await getMainCanvas(page)
      const png = await page.screenshot({
        clip: {
          x: box.x + box.width / 2 - screenSize.width / 2,
          y: box.y + box.height / 2 - screenSize.height / 2,
          width: screenSize.width,
          height: screenSize.height,
        },
      })
      // Where each text's line is, in screen pixels, from the saved project.
      const res = await page.request.get(`/api/projects/${encodeURIComponent(project)}`)
      const saved = (await res.json()).project
      const objects = saved.screens.find((s: any) => !s.isMaster).objects
      const px = (size: string) => {
        const ppm = saved.settings.pixelsPerMm as number
        const mm: Record<string, number> = { micro: 1.5, mini: 1.8, standard: 2.1, large: 2.4, xl: 3.0, xxl: 4.2, huge: 6.2 }
        return Math.round(mm[size] * ppm)
      }
      const callouts = lines.map(([size, name], i) => {
        const o = objects.find((x: any) => x.id === `obj-${i + 1}`)
        expect(o.properties.textStyle, name).toBe(size)
        return { name: `${name} · ${px(size)} px`, y: o.y + o.height / 2, x: 64 }
      })
      const dataUrl = await page.evaluate(
        async ({ src, callouts, w, h }) => {
          const img = new Image()
          img.src = src
          await img.decode()
          const k = img.width / w
          const right = 230
          const c = document.createElement("canvas")
          c.width = img.width + right * k
          c.height = img.height
          const ctx = c.getContext("2d")!
          ctx.fillStyle = "#ffffff"
          ctx.fillRect(0, 0, c.width, c.height)
          ctx.drawImage(img, 0, 0)
          ctx.scale(k, k)
          ctx.font = "600 15px system-ui, sans-serif"
          ctx.textBaseline = "middle"
          // Each label on its text's line, right of the screen: a dot at the
          // card's edge, a dashed line out to the name.
          for (const cl of callouts as { name: string; x: number; y: number }[]) {
            ctx.strokeStyle = "#e11d74"
            ctx.fillStyle = "#e11d74"
            ctx.lineWidth = 1.5
            ctx.setLineDash([4, 3])
            ctx.beginPath()
            ctx.moveTo(424, cl.y)
            ctx.lineTo(w + 14, cl.y)
            ctx.stroke()
            ctx.setLineDash([])
            ctx.beginPath()
            ctx.arc(424, cl.y, 3, 0, Math.PI * 2)
            ctx.fill()
            ctx.fillText(cl.name, w + 22, cl.y)
          }
          return c.toDataURL("image/webp", 0.9)
        },
        { src: `data:image/png;base64,${png.toString("base64")}`, callouts, w: screenSize.width, h: screenSize.height },
      )
      fs.writeFileSync(path.join(dir, "schriftgroessen.webp"), Buffer.from(dataUrl.replace(/^data:image\/webp;base64,/, ""), "base64"))
    } finally {
      await deleteProject(page, project)
      await deleteProject(page, base)
    }
    expect(fs.existsSync(path.join(dir, "schriftgroessen.webp"))).toBe(true)
  })
})

// The size scale's three fields, as the handbook shows them (Task 11 of the
// size scale): Text style and Bold, Size, and Typography beside the theme -
// on a 4.3B, which gives a scale and three typographies.
test.describe("handbook: the scale's fields", () => {
  test.use({ viewport: { width: VIEWPORT_WIDTH, height: 1000 }, deviceScaleFactor: 2 })

  test("Text style, Size and Typography", async ({ page }, testInfo) => {
    const dir = shotsDir(testInfo)
    await page.goto("/")
    await waitForDeviceGate(page)
    await (await revealDevice(page, "waveshare-touch-lcd-4v3b", "curated")).dblclick()
    const name = `handbook fields ${Date.now().toString(36)}`
    await createProject(page, name)
    await waitForEditorReady(page)
    try {
      await page.getByRole("button", { name: "Slider", exact: true }).first().click()
      const { box } = await getMainCanvas(page)
      const from = devicePoint(box, 200, 200, { width: 800, height: 480 })
      const to = devicePoint(box, 600, 240, { width: 800, height: 480 })
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await page.mouse.move(to.x, to.y, { steps: 5 })
      await page.mouse.up()

      const section = (field: string) => page.locator(field).locator("xpath=ancestor::section[1]")
      await expect(page.locator("#sizeStep")).toHaveValue("m")
      await section("#sizeStep").screenshot({ path: path.join(dir, "feld-size.png") })
      await expect(page.locator("#textStyle")).toHaveValue("xl")
      await section("#textStyle").screenshot({ path: path.join(dir, "feld-text-style.png") })

      await page.keyboard.press("Escape")
      await page.locator("[data-screen-id]").filter({ hasText: "Master 1" }).click()
      await expect(page.locator("#typography")).toHaveValue("Standard")
      await section("#typography").screenshot({ path: path.join(dir, "feld-typography.png") })
    } finally {
      await deleteProject(page, name)
    }
    for (const shot of ["feld-size", "feld-text-style", "feld-typography"]) {
      expect(fs.existsSync(path.join(dir, `${shot}.png`)), shot).toBe(true)
    }
  })
})

// «Manage Screens» and the screens list beside the designer's other furniture
// (tasks/graph-surface-plan.md S6): the demo's camper, its pages in the main
// row, a history below «Energie» and a settings screen hidden.
test.describe("handbook: Manage Screens", () => {
  test.use({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 2 })

  // The camper with «Verlauf» below «Energie» and «Einstellungen» hidden.
  async function camperComb(testInfo: import("@playwright/test").TestInfo): Promise<string> {
    const camper: any = await buildCamperProject(new Uint8Array(fs.readFileSync(path.join(ROOT, "public", "ddf", `${DEVICE_ID}.ddf.zip`))))
    const heizung = camper.screens.find((s: any) => s.id === "screen-heizung")
    const like = (id: string, name: string, more: object) => ({
      ...JSON.parse(JSON.stringify(heizung).replace(/"Heizung"/g, JSON.stringify(name)).replace(/"(obj-[^"]*|title-[^"]*)"/g, `"$1-${id}"`)),
      id,
      name,
      ...more,
    })
    camper.screens.push(
      like("screen-verlauf", "Verlauf", { iconAssetId: "icon-battery", dock: { screenId: "screen-energie", edge: "down" } }),
      like("screen-einstellungen", "Einstellungen", { hidden: true }),
    )
    expect(camper.screens.some((s: any) => s.id === "screen-energie")).toBe(true)
    const zip = testInfo.outputPath("camper.zip")
    fs.writeFileSync(zip, Buffer.from(await (await buildEditableProjectZip({ ...camper, nextId: 1000 })).arrayBuffer()))
    return zip
  }

  test("the comb, and the list's marks", async ({ page }, testInfo) => {
    const dir = shotsDir(testInfo)
    await loadProject(page, await camperComb(testInfo))

    // The list: «Verlauf» indented under «Energie», marked ↓.
    await expect(page.locator('[data-screen-id="screen-verlauf"]')).toHaveAttribute("data-dock", "down")
    await page.getByTestId("screens-panel").screenshot({ path: path.join(dir, "screen-liste.png") })

    await openManageScreens(page)
    const view = page.getByTestId("manage-screens")
    await expect(view.locator('[data-column="screen-energie"] [data-screen-card="screen-verlauf"]')).toHaveCount(1)
    await expect(view.getByTestId("apart-hidden").locator('[data-screen-card="screen-einstellungen"]')).toHaveCount(1)
    await page.waitForTimeout(500)
    // The view alone: the projects beside it are whatever the server has.
    await view.screenshot({ path: path.join(dir, "manage-screens.png") })

    for (const shot of ["screen-liste", "manage-screens"]) expect(fs.existsSync(path.join(dir, `${shot}.png`)), shot).toBe(true)
  })

  // The preview's swipe (S7): «Energie» pushed up half way, «Verlauf» coming
  // in from below; then «Verlauf» with its pull tab at the top.
  test("the preview's swipe and the pull tab", async ({ page }, testInfo) => {
    const dir = shotsDir(testInfo)
    await loadProject(page, await camperComb(testInfo))
    await page.evaluate(() => ((window as { __pullTabFrozenNudge?: number }).__pullTabFrozenNudge = 0))
    await page.getByRole("button", { name: "Preview", exact: true }).click()
    const { canvas, box } = await getMainCanvas(page)
    await expect(canvas).toHaveAttribute("data-pull-tabs", /down/)
    const from = devicePoint(box, 500, 300, SCREEN)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x, from.y - 200, { steps: 10 })
    await expect(canvas).toHaveAttribute("data-slide", "down -200")
    const device = (await canvas.getAttribute("data-device-bottom"))!
    const top = devicePoint(box, 0, 0, SCREEN)
    const clip = { x: top.x, y: top.y - 40, width: SCREEN.width, height: SCREEN.height + 80 }
    expect(Number(device)).toBeGreaterThan(0)
    await page.screenshot({ path: path.join(dir, "vorschau-wischen.png"), clip })
    await page.mouse.move(from.x, from.y - 300, { steps: 4 })
    await page.mouse.up()
    await expect(canvas).toHaveAttribute("data-slide", "")
    await expect(canvas).toHaveAttribute("data-pull-tabs", "up")
    await page.screenshot({ path: path.join(dir, "vorschau-lasche.png"), clip })

    for (const shot of ["vorschau-wischen", "vorschau-lasche"]) expect(fs.existsSync(path.join(dir, `${shot}.png`)), shot).toBe(true)
  })
})

// The clock page's picture (handbuch/objekte/uhr.md): the ten styles at
// 10:09 with their date, drawn by the designer's own renderer on test-render,
// as a device gets them.
test.describe("handbook: the clock's ten styles", () => {
  test("uhr-stile", async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    const dir = shotsDir(testInfo)
    const styles = ["pressure", "roadster", "cockpit", "rally", "engraving", "bluered", "modern", "vfd", "flip", "text"]
    const cell = 170
    const objects = styles.map((style, i) => {
      const x = (i % 5) * cell + 5, y = Math.floor(i / 5) * cell + 5, s = cell - 10
      const box = style === "vfd" ? { width: s, height: Math.round(s / 2) }
        : style === "flip" ? { width: s, height: Math.round((s * 170) / 200) }
        : style === "text" ? { width: s, height: 44 } : { width: s, height: s }
      return {
        id: style, type: "clock", zIndex: 1, x, y: y + Math.round((s - box.height) / 2), ...box,
        properties: { style, showDate: true, showSeconds: false, datePosition: "below", dateFormat: "medium", color: "#1d1b20", textAlign: "center", fontSize: 18 },
      }
    })
    const project = {
      name: "styles", screenWidth: 5 * cell, screenHeight: 2 * cell + 10,
      settings: { colorDepth: "24bit", dateLanguage: "de" }, fonts: [], assets: [], topics: [],
      screens: [{ id: "s", name: "S", backgroundColor: "#ffffff", objects }],
    }
    await page.goto("/test-render")
    await page.waitForFunction(() => (window as any).__testRenderReady === true, undefined, { timeout: 90_000 })
    const url: string = await page.evaluate(
      (p) => (window as any).__renderScreenForTest({ project: p, screenIndex: 0, topicOverrides: {}, clock: "2026-12-06T10:09:30+01:00" }),
      project,
    )
    fs.writeFileSync(path.join(dir, "uhr-stile.png"), Buffer.from(url.replace(/^data:image\/png;base64,/, ""), "base64"))
    expect(fs.statSync(path.join(dir, "uhr-stile.png")).size).toBeGreaterThan(20_000)
  })
})

// The night screen's picture (handbuch/geraete/einrichten.md, «Nachtscreen»,
// docs/2026-12-06-night-screen.md): a hidden screen of a 4" with a Clock in
// the style VFD and its date, black around it, as the device draws it at
// night.
test.describe("handbook: a night screen", () => {
  test("nachtscreen", async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    const dir = shotsDir(testInfo)
    const project = {
      name: "night", screenWidth: 480, screenHeight: 480,
      settings: { colorDepth: "16bit", dateLanguage: "de" }, fonts: [], assets: [], topics: [],
      screens: [{
        id: "nacht", name: "Nacht", hidden: true, backgroundColor: "#000000",
        objects: [{
          id: "uhr", type: "clock", zIndex: 1, x: 40, y: 140, width: 400, height: 200,
          properties: { style: "vfd", showDate: true, showSeconds: false, datePosition: "below", dateFormat: "medium", color: "#ffb000", textAlign: "center", fontSize: 24 },
        }],
      }],
    }
    await page.goto("/test-render")
    await page.waitForFunction(() => (window as any).__testRenderReady === true, undefined, { timeout: 90_000 })
    const url: string = await page.evaluate(
      (p) => (window as any).__renderScreenForTest({ project: p, screenIndex: 0, topicOverrides: {}, clock: "2026-12-06T02:41:00+01:00" }),
      project,
    )
    fs.writeFileSync(path.join(dir, "nachtscreen.png"), Buffer.from(url.replace(/^data:image\/png;base64,/, ""), "base64"))
    expect(fs.statSync(path.join(dir, "nachtscreen.png")).size).toBeGreaterThan(3_000)
  })
})
