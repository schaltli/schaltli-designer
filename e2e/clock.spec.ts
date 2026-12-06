import { test, expect, type Page } from "@playwright/test"
import JSZip from "jszip"
import fs from "fs"
import os from "os"
import path from "path"
import { chooseDevice, createProject, loadProject, objectTreeRow, openFrameSection, waitForDeviceGate, waitForEditorReady } from "./helpers"
import { seedRoundFixtureDdf, seedWaveshare4v3bDdf } from "./ddf-seed"
import { CLOCK_STYLES, CLOCK_STYLE_LABELS, clockAspect, clockSizeFor, normalizeClock } from "../lib/clock"
import { clockChars } from "../lib/clock-bake"
import { dateNames } from "../lib/clock-time"
import { placedSize } from "../lib/placing"

// The Clock in the designer (docs/2026-12-06-clock.md, tasks/clock-todo.md
// C5): its properties and their defaults, the shape each style keeps, and
// Modern drawn at a fixed time, at none, and with the date.

const SWITCH_TEST_PROJECT = path.join(__dirname, "..", "test-projects", "switch-test-project.zip")
const FIXED = "2026-12-06T10:09:30+01:00"

async function projectWithClock(properties: Record<string, unknown> = { style: "modern" }): Promise<string> {
  const zip = await JSZip.loadAsync(fs.readFileSync(SWITCH_TEST_PROJECT))
  const project = JSON.parse(await zip.file("project.json")!.async("string"))
  project.screens[0].objects = [{ id: "obj-clock", type: "clock", zIndex: 1, x: 40, y: 40, width: 160, height: 160, properties }]
  zip.file("project.json", JSON.stringify(project))
  const file = path.join(os.tmpdir(), `clock-${Date.now()}-${Math.floor(Math.random() * 1e6)}.zip`)
  fs.writeFileSync(file, await zip.generateAsync({ type: "nodebuffer" }))
  return file
}

test.describe("Clock properties", () => {
  test("ten styles with their labels; a new one is Modern without date and seconds", () => {
    expect(CLOCK_STYLES).toHaveLength(10)
    expect(CLOCK_STYLE_LABELS.bluered).toBe("Blue and red")
    expect(CLOCK_STYLE_LABELS.flip).toBe("Flip clock")
    expect(normalizeClock(undefined)).toEqual({ style: "modern", showDate: false, showSeconds: false, animation: true, dateFormat: "medium", datePosition: "before" })
    expect(normalizeClock({ style: "nonsense", showDate: true }).style).toBe("modern")
    expect(placedSize("clock", 8)).toEqual({ width: 160, height: 160 })
  })

  test("a dial stays round, Text takes any shape, a style change keeps the width", () => {
    expect(clockAspect({ style: "modern", showSeconds: false, showDate: false })).toBe(1)
    expect(clockAspect({ style: "text", showSeconds: false, showDate: false })).toBeNull()
    expect(clockSizeFor({ style: "vfd", showSeconds: false, showDate: false }, 200, 200)).toEqual({ width: 200, height: 100 })
    expect(clockSizeFor({ style: "text", showSeconds: false, showDate: false }, 200, 37)).toEqual({ width: 200, height: 37 })
  })

  test("a text's strip holds every character it can show, each once", () => {
    const chars = clockChars("{wd} {d}", dateNames("de"))
    for (const ch of "0123456789 SoMDiFrSa") expect(chars).toContain(ch)
    expect(new Set(chars).size).toBe(chars.length)
    expect(clockChars("{HH}:{mm}", dateNames("de"), "--:--")).toBe("0123456789-:")
  })
})

/** Modern 160 px across at (20, 20) on a white 200 × 200 screen, at `clock`. */
async function drawModern(page: Page, clock: string, properties: Record<string, unknown> = {}) {
  await page.evaluate(
    ([req]) => (window as any).__renderScreenForTest(req),
    [
      {
        project: {
          name: "clock",
          screenWidth: 200,
          screenHeight: 200,
          settings: { colorDepth: "24bit" },
          fonts: [],
          assets: [],
          topics: [],
          screens: [
            {
              id: "s1",
              name: "One",
              backgroundColor: "#ffffff",
              objects: [{ id: "c", type: "clock", zIndex: 1, x: 20, y: 20, width: 160, height: 160, properties: { style: "modern", ...properties } }],
            },
          ],
        },
        screenIndex: 0,
        topicOverrides: {},
        clock,
      },
    ] as const,
  )
  return (points: [number, number][]) =>
    page.evaluate((pts) => {
      const ctx = (document.querySelector("canvas") as HTMLCanvasElement).getContext("2d")!
      return pts.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3)))
    }, points)
}

const light = (c: number[]) => c[0] > 200 && c[1] > 200 && c[2] > 200
const dark = (c: number[]) => c[0] < 40 && c[1] < 40 && c[2] < 40

test.describe("Modern drawn", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/test-render")
    await page.waitForFunction(() => (window as any).__testRenderReady === true)
  })

  // The centre is (100, 100), 0.8 px a face unit. At 10:09:30 without
  // seconds the minute hand stands at 54°, the hour hand at 304.5°; 50 units
  // out on the minute hand is (132, 76), 30 units out on the hour hand (80, 86).
  test("at 10:09:30 the hands stand where the time says, without a time there are none", async ({ page }) => {
    const at = await drawModern(page, FIXED)
    const [minute, hour, six] = await at([
      [132, 76],
      [80, 86],
      [100, 140],
    ])
    expect(light(minute), `minute hand ${minute}`).toBe(true)
    expect(light(hour), `hour hand ${hour}`).toBe(true)
    expect(dark(six), `the dial at six ${six}`).toBe(true)

    const none = await drawModern(page, "none")
    const [noMinute, noHour] = await none([
      [132, 76],
      [80, 86],
    ])
    expect(dark(noMinute), `no minute hand ${noMinute}`).toBe(true)
    expect(dark(noHour), `no hour hand ${noHour}`).toBe(true)
  })

  test("with seconds the seconds hand points at six in blue at :30", async ({ page }) => {
    const at = await drawModern(page, FIXED, { showSeconds: true })
    const [six] = await at([[100, 140]])
    // The hand is 1 px wide and its middle on a pixel edge: blue mixed into the dial.
    expect(six[2] > 110 && six[2] > six[0] * 2.5, `seconds hand ${six}`).toBe(true)
  })

  test("with the date, its window says the day under the centre", async ({ page }) => {
    const box: [number, number][] = []
    for (let y = 120; y < 134; y++) for (let x = 84; x < 116; x++) box.push([x, y])
    const lit = (cs: number[][]) => cs.filter((c) => c[0] > 110).length
    expect(lit(await (await drawModern(page, FIXED))(box))).toBe(0)
    expect(lit(await (await drawModern(page, FIXED, { showDate: true }))(box))).toBeGreaterThan(10)
  })
})

test.describe("Clock in the editor", () => {
  test.beforeEach(async () => {
    await seedRoundFixtureDdf()
  })

  test("Style, Date and Seconds; resized it stays round", async ({ page }) => {
    await loadProject(page, await projectWithClock())
    await objectTreeRow(page, "obj-clock").click()
    await expect(page.locator("#clockStyle")).toHaveValue("modern")
    await page.getByText("Show the date").click()
    await page.getByText("Show the seconds").click()
    await expect(page.getByText("Show the date").locator("xpath=..").locator("input")).toBeChecked()
    await openFrameSection(page)
    await page.locator("#width").fill("120")
    await page.locator("#width").blur()
    await expect(page.locator("#height")).toHaveValue("120")
  })
})

test.describe("Clock in the palette", () => {
  test("offered on a device that declares it", async ({ page }) => {
    const deviceId = "e2e-clock-4v3b"
    test.skip(
      !(await seedWaveshare4v3bDdf(deviceId, (m) => {
        const types: string[] = m.supportedObjectTypes ?? m.device?.supportedObjectTypes ?? []
        if (!types.includes("clock")) types.push("clock")
      })),
      "schaltli-firmware not checked out",
    )
    await page.goto("/")
    await waitForDeviceGate(page)
    await chooseDevice(page, deviceId, "auto-discovered")
    await createProject(page)
    await waitForEditorReady(page)
    await expect(page.getByTestId("palette").getByRole("button", { name: "Clock", exact: true })).toBeVisible()
  })
})
