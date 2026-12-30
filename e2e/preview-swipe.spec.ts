import { test, expect, type Page } from "@playwright/test"
import fs from "fs"
import path from "path"
import { devicePoint, getMainCanvas, loadProject } from "./helpers"
import { buildCamperProject } from "../deploy/demo/camper-project"
import { buildEditableProjectZip } from "../lib/project-zip"
import { pullTabSides } from "../lib/hardware-button-actions"
import { PULL_TAB, contentArea, pullTabNudge, pullTabRect } from "../lib/pull-tabs"

// The preview's swipe and the pull tab (docs/2026-10-17-screen-graph.md
// decision 9, taken into the designer by the user on 2026-10-18): a drag
// over the screen where nothing else owns it is a swipe; towards a neighbour
// the screen follows the finger, and far enough it goes there. A short line
// on each edge a swipe leads to a neighbour from shows that it does.


// The demo's camper on a 4.3B, a touch device: its swipes are among the
// project's buttons. MaxxFan lies below Energie; the row is Energie, Licht,
// Wasser, Heizung, with a navigator on the left.
const SCREEN = { width: 800, height: 480 }
async function camperDocked(testInfo: { outputPath: (name: string) => string }): Promise<string> {
  const ddf = path.join(__dirname, "..", "public", "ddf", "waveshare-touch-lcd-4v3b.ddf.zip")
  const camper: any = await buildCamperProject(new Uint8Array(fs.readFileSync(ddf)))
  camper.screens.find((s: any) => s.id === "screen-maxxfan").dock = { screenId: "screen-energie", edge: "down" }
  const out = testInfo.outputPath("camper-docked.zip")
  fs.writeFileSync(out, Buffer.from(await (await buildEditableProjectZip({ ...camper, nextId: 1000 })).arrayBuffer()))
  return out
}

test.describe("the pull tab", () => {
  const master = { id: "m", name: "M", isMaster: true, objects: [] } as any
  const a = { id: "a", name: "A", objects: [], masterScreenId: "m" } as any
  const b = { id: "b", name: "B", objects: [], masterScreenId: "m" } as any
  const a1 = { id: "a1", name: "A'", objects: [], masterScreenId: "m", dock: { screenId: "a", edge: "down" } } as any

  test("stands on each edge a swipe leads to a neighbour from, and not where the screen's own swipe takes it", () => {
    // The row is a ring (2026-10-30): with two screens in it, B lies on both sides of A.
    expect(pullTabSides(a, master, [master, a, b, a1]).sort()).toEqual(["down", "left", "right"])
    expect(pullTabSides(a1, master, [master, a, b, a1])).toEqual(["up"])
    const own = { ...a, buttonActions: { "swipe-up": { type: "none" } } }
    expect(pullTabSides(own, master, [master, own, b, a1]).sort()).toEqual(["left", "right"])
    // An own action that goes there all the same keeps its tab, as a device
    // reading the export decides it (device contract §2.10).
    const there = { ...a, buttonActions: { "swipe-left": { type: "next-screen" }, "swipe-up": { type: "goto-screen", targetScreenId: "a1" } } }
    expect(pullTabSides(there, master, [master, there, b, a1]).sort()).toEqual(["down", "left", "right"])
  })

  test("is a short bar centred on the edge of what moves, nudged towards the middle now and then", () => {
    const whole = contentArea(400, 300)
    expect(pullTabRect("down", whole)).toEqual({ x: 184, y: 290, width: 32, height: 4 })
    expect(pullTabRect("left", whole, 3)).toEqual({ x: 9, y: 134, width: 4, height: 32 })
    // Beside a navigator on the left: on the edges of what moves, not on the strip.
    const beside = contentArea(400, 300, { x: 0, y: 0, width: 100, height: 300, properties: { edge: "left" } })
    expect(beside).toEqual({ x: 100, y: 0, width: 300, height: 300 })
    expect(pullTabRect("left", beside).x).toBe(106)
    expect(pullTabRect("down", beside).x).toBe(234)
    expect(contentArea(400, 300, { x: 0, y: 240, width: 400, height: 60, properties: { edge: "bottom" } })).toEqual({ x: 0, y: 0, width: 400, height: 240 })
    expect(pullTabNudge(0)).toBe(0)
    expect(pullTabNudge(PULL_TAB.nudgeMs / 2)).toBe(PULL_TAB.nudge)
    expect(pullTabNudge(PULL_TAB.nudgeMs + 1)).toBe(0)
    expect(pullTabNudge(PULL_TAB.period + PULL_TAB.nudgeMs / 2)).toBe(PULL_TAB.nudge)
  })
})

test.describe("the preview's swipe", () => {
  const shown = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`^${name}`) }).first()
  async function press(page: Page) {
    const { box } = await getMainCanvas(page)
    // Beside the navigator, off the energy diagram's nodes.
    const from = devicePoint(box, 680, 430, SCREEN)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    return from
  }

  test("towards a neighbour the screen follows the finger; far enough it goes there, short of it it springs back", async ({ page }, testInfo) => {
    await loadProject(page, await camperDocked(testInfo))
    await page.getByRole("button", { name: "Preview", exact: true }).click()
    const { canvas } = await getMainCanvas(page)
    await expect(shown(page, "Energie")).toHaveClass(/bg-accent/)
    // The row's first page: a neighbour to the right, one below, and - the
    // row being a ring - the last page to the left.
    await expect(canvas).toHaveAttribute("data-pull-tabs", /^(?=.*\bdown\b)(?=.*\bright\b)(?=.*\bleft\b)(?!.*\bup\b)/)

    // Short of the threshold: back where it was.
    let from = await press(page)
    await page.mouse.move(from.x, from.y - 25, { steps: 5 })
    await expect(canvas).toHaveAttribute("data-slide", "down -25")
    await page.mouse.up()
    await expect(canvas).toHaveAttribute("data-slide", "")
    await expect(shown(page, "Energie")).toHaveClass(/bg-accent/)

    // Far enough: the screen below, without a toast - the slide said it.
    from = await press(page)
    await page.mouse.move(from.x, from.y - 120, { steps: 8 })
    await expect(canvas).toHaveAttribute("data-slide", "down -120")
    await page.mouse.up()
    await expect(shown(page, "MaxxFan")).toHaveClass(/bg-accent/)
    await expect(canvas).toHaveAttribute("data-slide", "")
    await expect(page.getByText("→ Go to the screen below")).toHaveCount(0)
    await expect(canvas).toHaveAttribute("data-pull-tabs", "up")

    // Down again, and back.
    from = await press(page)
    await page.mouse.move(from.x, from.y + 100, { steps: 8 })
    await page.mouse.up()
    await expect(shown(page, "Energie")).toHaveClass(/bg-accent/)

    // Up on the screen below: nothing lies below it, so nothing follows.
    await shown(page, "MaxxFan").click()
    from = await press(page)
    await page.mouse.move(from.x, from.y - 100, { steps: 8 })
    await expect(canvas).toHaveAttribute("data-slide", "")
    await page.mouse.up()
    await expect(shown(page, "MaxxFan")).toHaveClass(/bg-accent/)
  })

  // The van's 4.3B, 2026-10-30: from the last page a swipe jumped to the
  // first at release without following the finger. The row is a ring now.
  test("from the last page of the row the first follows the finger, as any neighbour does", async ({ page }, testInfo) => {
    await loadProject(page, await camperDocked(testInfo))
    await page.getByRole("button", { name: "Preview", exact: true }).click()
    const { canvas } = await getMainCanvas(page)
    await shown(page, "Heizung").click()
    await expect(shown(page, "Heizung")).toHaveClass(/bg-accent/)
    await expect(canvas).toHaveAttribute("data-pull-tabs", /\bright\b/)
    const from = await press(page)
    await page.mouse.move(from.x - 300, from.y, { steps: 10 })
    await expect(canvas).toHaveAttribute("data-slide", /^right -\d+/)
    await page.mouse.up()
    await expect(shown(page, "Energie")).toHaveClass(/bg-accent/)
  })

  test("the navigator's marker glides with the finger, settles a little past and back; to a screen off the row it jumps", async ({ page }, testInfo) => {
    await loadProject(page, await camperDocked(testInfo))
    await page.getByRole("button", { name: "Preview", exact: true }).click()
    const { canvas } = await getMainCanvas(page)
    await expect(shown(page, "Energie")).toHaveClass(/bg-accent/)
    // Every value the marker takes, frame by frame.
    await canvas.evaluate((el) => {
      const seen: string[] = ((window as any).__markers = [])
      new MutationObserver(() => seen.push(el.getAttribute("data-navigator-marker") ?? "")).observe(el, { attributes: true, attributeFilter: ["data-navigator-marker"] })
    })
    const markers = async () => ((await page.evaluate(() => (window as any).__markers)) as string[]).filter(Boolean).map((m) => m.split(" ").map(Number))
    const strip = async () => (await canvas.screenshot()).toString("base64")
    const rest = await strip()
    await canvas.screenshot({ path: testInfo.outputPath("marker-rest.png") })

    // Part of the way beside the strip: part of an entry on.
    let from = await press(page)
    await page.mouse.move(from.x - (300 * (await getMainCanvas(page)).box.width) / SCREEN.width, from.y, { steps: 10 })
    await expect(canvas).toHaveAttribute("data-navigator-marker", /^0 \d+$/)
    const part = Number((await canvas.getAttribute("data-navigator-marker"))!.split(" ")[1])
    expect(await strip()).not.toBe(rest)
    await canvas.screenshot({ path: testInfo.outputPath("marker-mid-swipe.png") })
    await page.mouse.up()
    await expect(canvas).toHaveAttribute("data-navigator-marker", "")
    await expect(shown(page, "Licht")).toHaveClass(/bg-accent/)
    const offsets = (await markers()).map(([, o]) => o)
    // At rest one entry on - past it first, and back onto it.
    const entry = offsets.at(-1)!
    expect(entry).toBeGreaterThanOrEqual(64)
    expect(part).toBeGreaterThan(entry / 4)
    expect(part).toBeLessThan(entry)
    expect(Math.max(...offsets)).toBeGreaterThan(entry)
    expect(Math.max(...offsets)).toBeLessThanOrEqual(entry + Math.ceil(entry / 10))

    // A swipe let go short of the threshold: the marker goes back.
    await page.evaluate(() => ((window as any).__markers.length = 0))
    from = await press(page)
    await page.mouse.move(from.x + 20, from.y, { steps: 4 })
    await expect(canvas).toHaveAttribute("data-navigator-marker", /^1 -\d+$/)
    await page.mouse.up()
    await expect(canvas).toHaveAttribute("data-navigator-marker", "")
    await expect(shown(page, "Licht")).toHaveClass(/bg-accent/)
    expect((await markers()).at(-1)).toEqual([1, 0])

    // Down to MaxxFan, off the main row: no marker glides, the way back shows at the end.
    await shown(page, "Energie").click()
    await page.evaluate(() => ((window as any).__markers.length = 0))
    from = await press(page)
    await page.mouse.move(from.x, from.y - 120, { steps: 8 })
    await expect(canvas).toHaveAttribute("data-slide", "down -120")
    await page.mouse.up()
    await expect(shown(page, "MaxxFan")).toHaveClass(/bg-accent/)
    expect(await markers()).toEqual([])
  })

  test("outside the preview a drag on the screen is no swipe, and no tab is drawn", async ({ page }, testInfo) => {
    await loadProject(page, await camperDocked(testInfo))
    const { canvas } = await getMainCanvas(page)
    await expect(canvas).not.toHaveAttribute("data-pull-tabs", /\S/)
  })
})

test.describe("the pull tab's nudge", () => {
  test("stands still under test automation unless a test sets it, and then moves the tab", async ({ page }, testInfo) => {
    await loadProject(page, await camperDocked(testInfo))
    // The energy diagram's motion stands still: only the tab may move.
    await page.evaluate(() => ((window as any).__energyFrozenPhase = 0))
    await page.getByRole("button", { name: "Preview", exact: true }).click()
    const { canvas } = await getMainCanvas(page)
    await expect(canvas).toHaveAttribute("data-pull-tabs", /down/)
    // The preview asks for pictures of its own (16 here), and draws again as
    // each arrives: late ones, on a busy machine, changed the canvas after
    // «at rest» was taken (2026-12-30, seen with images 700 ms late). So at
    // rest is once they are all there and the canvas stood still a second.
    const picture = () => canvas.screenshot()
    let rest = await picture()
    let since = Date.now()
    await expect(async () => {
      const now = await picture()
      if (!now.equals(rest)) {
        rest = now
        since = Date.now()
      }
      expect(Date.now() - since).toBeGreaterThan(1000)
    }).toPass({ timeout: 20000, intervals: [200] })
    // From there the picture stays as it is, through a whole period of the nudge.
    await page.waitForTimeout(PULL_TAB.period + 200)
    const later = await picture()
    if (!later.equals(rest)) {
      await testInfo.attach("at-rest", { body: rest, contentType: "image/png" })
      await testInfo.attach("a-period-later", { body: later, contentType: "image/png" })
    }
    expect(later.equals(rest)).toBe(true)
    // Set, it moves the tab.
    await page.evaluate(() => ((window as any).__pullTabFrozenNudge = 6))
    await expect.poll(async () => (await picture()).equals(rest)).toBe(false)
  })
})
