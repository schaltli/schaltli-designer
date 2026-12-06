import { test, expect, type Page } from "@playwright/test"
import JSZip from "jszip"
import fs from "fs"
import os from "os"
import path from "path"
import { chooseDevice, createProject, loadProject, objectTreeRow, openFrameSection, waitForDeviceGate, waitForEditorReady } from "./helpers"
import { seedRoundFixtureDdf, seedWaveshare4v3bDdf } from "./ddf-seed"
import { CLOCK_STYLES, CLOCK_STYLE_LABELS, clockAspect, clockSizeFor, clockTextLines, normalizeClock } from "../lib/clock"
import { clockChars } from "../lib/clock-bake"
import { clockFields, dateNames, formatClock, parseClock } from "../lib/clock-time"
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

/** VFD 200 × 100 at (0, 50) on a white 200 × 200 screen, at `clock`; the pixels of the box `x0..x1 × y0..y1`. */
async function drawVfd(page: Page, clock: string, properties: Record<string, unknown> = {}, dateLanguage = "de") {
  await page.evaluate(
    ([req]) => (window as any).__renderScreenForTest(req),
    [
      {
        project: {
          name: "clock",
          screenWidth: 200,
          screenHeight: 200,
          settings: { colorDepth: "24bit", dateLanguage },
          fonts: [],
          assets: [],
          topics: [],
          screens: [
            {
              id: "s1",
              name: "One",
              backgroundColor: "#ffffff",
              objects: [{ id: "c", type: "clock", zIndex: 1, x: 0, y: 50, width: 200, height: 100, properties: { style: "vfd", ...properties } }],
            },
          ],
        },
        screenIndex: 0,
        topicOverrides: {},
        clock,
      },
    ] as const,
  )
  return (x0: number, y0: number, x1: number, y1: number) =>
    page.evaluate(
      ([a, b, c, d]) => Array.from((document.querySelector("canvas") as HTMLCanvasElement).getContext("2d")!.getImageData(a, b, c - a, d - b).data),
      [x0, y0, x1, y1],
    )
}

/** Lit VFD pixels: the cyan at full strength, not the unlit «88:88» behind it. */
const litCyan = (px: number[]) => {
  let n = 0
  for (let i = 0; i < px.length; i += 4) if (px[i + 1] > 150 && px[i + 2] > 120 && px[i] < 140) n++
  return n
}

test.describe("VFD drawn", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/test-render")
    await page.waitForFunction(() => (window as any).__testRenderReady === true)
  })

  // The face is 200 × 100 units here, a pixel a unit: the time's row is
  // y 40..80 of the face, 90..130 on the screen; the seconds right of x 150.
  test("the time lit at a fixed time; without a time only the dashes", async ({ page }) => {
    const at = await drawVfd(page, FIXED)
    const time = litCyan(await at(20, 90, 150, 130))
    const none = litCyan(await (await drawVfd(page, "none"))(20, 90, 150, 130))
    expect(time, "10:09 lights its digits").toBeGreaterThan(200)
    expect(none, "--:-- lights only the dashes").toBeGreaterThan(5)
    expect(none).toBeLessThan(time / 3)
  })

  test("with seconds they stand small at the right; without, nothing is lit there", async ({ page }) => {
    // Right of the time (x 42..157 without seconds), where the seconds stand.
    const without = litCyan(await (await drawVfd(page, FIXED))(162, 105, 190, 130))
    const withSeconds = litCyan(await (await drawVfd(page, FIXED, { showSeconds: true }))(162, 105, 190, 130))
    expect(without).toBe(0)
    expect(withSeconds).toBeGreaterThan(20)
  })

  test("the date above the time, in the project's date language", async ({ page }) => {
    const row = [12, 66, 190, 82] as const
    expect(litCyan(await (await drawVfd(page, FIXED))(...row)), "no date without Show the date").toBe(0)
    const de = await (await drawVfd(page, FIXED, { showDate: true }, "de"))(...row)
    const fr = await (await drawVfd(page, FIXED, { showDate: true }, "fr"))(...row)
    expect(litCyan(de)).toBeGreaterThan(20)
    // «SO» against «DIM.»: the weekday at the left differs.
    expect(de.join(",") === fr.join(","), "another language writes other names").toBe(false)
  })
})

test.describe("Date language", () => {
  test.beforeEach(async () => {
    await seedRoundFixtureDdf()
  })

  test("in the project's settings, Deutsch by default, another language chosen there", async ({ page }) => {
    await loadProject(page, await projectWithClock({ style: "vfd", showDate: true }))
    await page.getByRole("button", { name: "Settings", exact: true }).click()
    await expect(page.getByRole("dialog")).toContainText("Project Settings")
    await expect(page.locator("#dateLanguage")).toContainText("Deutsch")
    await page.locator("#dateLanguage").click()
    await page.getByRole("option", { name: /^Français/ }).click()
    await expect(page.locator("#dateLanguage")).toContainText("Français")
  })
})

test.describe("Style Text", () => {
  test("its lines: the time, the date before, after or below it, --:-- without a time", () => {
    const base = { showDate: false, showSeconds: false, dateFormat: "medium", datePosition: "before" } as const
    expect(clockTextLines(base)).toEqual([{ pattern: "{HH}:{mm}", none: "--:--" }])
    expect(clockTextLines({ ...base, showSeconds: true })).toEqual([{ pattern: "{HH}:{mm}:{ss}", none: "--:--:--" }])
    expect(clockTextLines({ ...base, showDate: true })).toEqual([{ pattern: "{medium}  {HH}:{mm}", none: "--:--" }])
    expect(clockTextLines({ ...base, showDate: true, dateFormat: "short", datePosition: "after" })).toEqual([{ pattern: "{HH}:{mm}  {short}", none: "--:--" }])
    expect(clockTextLines({ ...base, showDate: true, dateFormat: "long", datePosition: "below" })).toEqual([
      { pattern: "{HH}:{mm}", none: "--:--" },
      { pattern: "{long}", none: "" },
    ])
    // The three formats as German writes them at the fixed time.
    const p = parseClock(FIXED)!
    const f = clockFields(p.utc + p.offset)
    const de = dateNames("de")
    expect(formatClock("{short}", f, de)).toBe("06.12.")
    expect(formatClock("{medium}", f, de)).toBe("So 6. Dez")
    expect(formatClock("{long}", f, de)).toBe("Sonntag, 6. Dezember")
  })

  test("below puts the date on a second line; without a time the first shows --:--", async ({ page }) => {
    await page.goto("/test-render")
    await page.waitForFunction(() => (window as any).__testRenderReady === true)
    const draw = async (clock: string, properties: Record<string, unknown>) => {
      await page.evaluate(
        ([req]) => (window as any).__renderScreenForTest(req),
        [
          {
            project: {
              name: "clock",
              screenWidth: 300,
              screenHeight: 100,
              settings: { colorDepth: "24bit" },
              fonts: [],
              assets: [],
              topics: [],
              screens: [
                {
                  id: "s1",
                  name: "One",
                  backgroundColor: "#ffffff",
                  objects: [{ id: "c", type: "clock", zIndex: 1, x: 10, y: 10, width: 280, height: 40, properties: { style: "text", color: "#000000", fontSize: 16, ...properties } }],
                },
              ],
            },
            screenIndex: 0,
            topicOverrides: {},
            clock,
          },
        ] as const,
      )
      // Dark pixels in the first line's band and in the second's.
      return page.evaluate(() => {
        const ctx = (document.querySelector("canvas") as HTMLCanvasElement).getContext("2d")!
        const dark = (y0: number, y1: number) => {
          const d = ctx.getImageData(10, y0, 280, y1 - y0).data
          let n = 0
          for (let i = 0; i < d.length; i += 4) if (d[i] < 100 && d[i + 1] < 100 && d[i + 2] < 100) n++
          return n
        }
        return { first: dark(10, 30), second: dark(30, 50) }
      })
    }
    const one = await draw(FIXED, { showDate: false })
    expect(one.first).toBeGreaterThan(20)
    expect(one.second).toBe(0)
    const below = await draw(FIXED, { showDate: true, datePosition: "below", dateFormat: "long" })
    expect(below.second).toBeGreaterThan(20)
    const none = await draw("none", { showDate: true, datePosition: "below" })
    expect(none.first, "--:--").toBeGreaterThan(3)
    expect(none.first).toBeLessThan(one.first)
    expect(none.second).toBe(0)
  })
})

test.describe("Flip clock", () => {
  // A synthetic text on a 20 × 20 card at (0, 0): a strip of one character,
  // a full block 20 high, so every row of a half is lit or not.
  const card = { x: 0, y: 0, w: 20, h: 20, top: 0x2104, bottom: 0x18c3, line: 0x0000 }
  const strip = { width: 40, alpha: new Uint8Array(40 * 20) }
  // «A» lit in the left 20 columns of the strip, «B» only in its top half of the right 20.
  for (let y = 0; y < 20; y++) for (let x = 0; x < 40; x++) strip.alpha[y * 40 + x] = x < 20 || y < 10 ? 255 : 0
  const readout = { chars: "AB", cells: [[0, 20, 20], [20, 20, 20]] as [number, number, number][], pad: 0, height: 20, x: 10, y: 0, align: "center" as const, color: 0xffff }
  const lit = (px: Uint16Array, y0: number, y1: number) => {
    let n = 0
    for (let y = y0; y < y1; y++) for (let x = 0; x < 20; x++) if (px[y * 20 + x] === 0xffff) n++
    return n
  }

  test("at rest the text and the hinge line; a change squashes the old upper half and grows the new lower one", async ({ page }) => {
    await page.goto("/test-render")
    await page.waitForFunction(() => (window as any).__testRenderReady === true)
    const draw = async (oldText: string, newText: string, frame: number) =>
      new Uint16Array(
        await page.evaluate((req) => (window as any).__flipForTest(req), {
          w: 20,
          h: 20,
          fill: 0x1111,
          readout,
          strip: { width: strip.width, alpha: Array.from(strip.alpha) },
          card,
          oldText,
          newText,
          frame,
        }),
      )
    const FRAMES = 8
    const rest = await draw("B", "A", FRAMES)
    expect(lit(rest, 0, 10), "the whole upper half lit").toBe(200)
    expect(lit(rest, 11, 20), "the lower half lit").toBe(180)
    expect(rest[10 * 20 + 5], "the hinge line across the middle").toBe(0x0000)
    expect(rest[10 * 20 + 0], "but not over the pins").toBe(0xffff)

    // From «A» (lit in both halves) to «B» (lit only above).
    const lower = async (frame: number) => lit(await draw("A", "B", frame), 11, 20)
    expect(await lower(0), "frame 0: the old lower half still there").toBe(180)
    expect(await lower(3), "frame 3: still the old lower half, the flap at the hinge").toBe(180)
    const four = await lower(4)
    expect(four, "frame 4: the new lower half grows over a quarter").toBeLessThan(180)
    expect(await lower(6)).toBeLessThan(four)
    expect(await lower(FRAMES - 1), "frame 7: at rest, «B» has no lower half").toBe(0)
    // The flap above: the old upper half squashed, the rest the new one's.
    expect(lit(await draw("B", "A", 1), 0, 10)).toBe(200)
  })

  test("its cards carry the time at a fixed time and dashes without; the export says flip only with Animation", async ({ page }) => {
    await page.goto("/test-render")
    await page.waitForFunction(() => (window as any).__testRenderReady === true)
    const project = (properties: Record<string, unknown>) => ({
      name: "clock",
      screenWidth: 200,
      screenHeight: 200,
      settings: { colorDepth: "24bit", dateLanguage: "de" },
      fonts: [],
      assets: [],
      topics: [],
      screens: [
        {
          id: "s1",
          name: "One",
          backgroundColor: "#ffffff",
          objects: [{ id: "c", type: "clock", zIndex: 1, x: 0, y: 0, width: 200, height: 130, properties: { style: "flip", ...properties } }],
        },
      ],
    })
    const light = async (clock: string) => {
      await page.evaluate(([req]) => (window as any).__renderScreenForTest(req), [{ project: project({}), screenIndex: 0, topicOverrides: {}, clock }] as const)
      // The hours' card, 26..96 × 27..103: the light ink on it.
      return page.evaluate(() => {
        const d = (document.querySelector("canvas") as HTMLCanvasElement).getContext("2d")!.getImageData(26, 27, 70, 76).data
        let n = 0
        for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 190) n++
        return n
      })
    }
    const at = await light(FIXED)
    const none = await light("none")
    expect(at, "«10» on the hours' card").toBeGreaterThan(300)
    expect(none, "«--» lights less").toBeGreaterThan(10)
    expect(none).toBeLessThan(at / 2)

    const exported = async (properties: Record<string, unknown>) => {
      const b64: string = await page.evaluate((p) => (window as any).__buildDeviceZipForTest(p), project(properties))
      const zip = await JSZip.loadAsync(Buffer.from(b64, "base64"))
      const json = JSON.parse(await zip.file("project.json")!.async("string"))
      return json.screens[0].objects[0].clock.texts
    }
    const on = await exported({})
    expect(on.map((t: any) => t.pattern)).toEqual(["{HH}", "{mm}"])
    expect(on.every((t: any) => t.transition === "flip" && t.card && t.card.w > 0)).toBe(true)
    const off = await exported({ animation: false })
    expect(off.every((t: any) => t.transition === undefined && t.card)).toBe(true)
  })
})

test.describe("The six dials after the gauge styles", () => {
  for (const style of ["pressure", "roadster", "cockpit", "rally", "engraving", "bluered"]) {
    test(`${style}: its hands where the time says, none without a time; its date only with one`, async ({ page }) => {
      await page.goto("/test-render")
      await page.waitForFunction(() => (window as any).__testRenderReady === true)
      const draw = async (clock: string) => {
        await page.evaluate(
          ([req]) => (window as any).__renderScreenForTest(req),
          [
            {
              project: {
                name: "clock",
                screenWidth: 200,
                screenHeight: 200,
                settings: { colorDepth: "24bit", dateLanguage: "de" },
                fonts: [],
                assets: [],
                topics: [],
                screens: [
                  {
                    id: "s1",
                    name: "One",
                    backgroundColor: "#ffffff",
                    objects: [{ id: "c", type: "clock", zIndex: 1, x: 0, y: 0, width: 200, height: 200, properties: { style, showDate: true, showSeconds: false } }],
                  },
                ],
              },
              screenIndex: 0,
              topicOverrides: {},
              clock,
            },
          ] as const,
        )
        return page.evaluate(() => Array.from((document.querySelector("canvas") as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, 200, 200).data))
      }
      const at = await draw(FIXED)
      const none = await draw("none")
      const differs = (x0: number, y0: number, x1: number, y1: number) => {
        let n = 0
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) {
            const i = (y * 200 + x) * 4
            if (Math.abs(at[i] - none[i]) + Math.abs(at[i + 1] - none[i + 1]) + Math.abs(at[i + 2] - none[i + 2]) > 60) n++
          }
        return n
      }
      // 10:09:30 - the minute hand at 57°, 50 units out at (142, 73); the hour hand at 305°, 30 units out at (75, 83).
      expect(differs(138, 69, 146, 77), "the minute hand").toBeGreaterThan(3)
      expect(differs(71, 79, 79, 87), "the hour hand").toBeGreaterThan(3)
      // Nothing changes at the far side, where no hand is at 10:09.
      expect(differs(95, 150, 105, 160), "no hand at six").toBe(0)
    })
  }
})

test.describe("The handbook's clock sources", () => {
  // handbuch/designer/mqtt-beispiele.md, «Die Uhrzeit aus Home Assistant oder Node-RED».
  const page = fs.readFileSync(path.join(__dirname, "..", "handbuch", "designer", "mqtt-beispiele.md"), "utf8")

  test("the Node-RED function writes a local time a display takes", () => {
    const section = page.slice(page.indexOf("{#uhrzeit}"))
    const code = /```js\r?\n([\s\S]*?)```/.exec(section)![1]
    const msg: any = {}
    new Function("msg", code)(msg)
    expect(msg.topic).toBe("schaltli/clock")
    expect(msg.retain).toBe(false)
    const parsed = parseClock(msg.payload)
    expect(parsed, msg.payload).not.toBeNull()
    expect(parsed!.offset / 60, "the offset is the local one").toBe(-new Date().getTimezoneOffset())
    expect(Math.abs(parsed!.utc * 1000 - Date.now())).toBeLessThan(5000)
  })

  test("Home Assistant's isoformat, microseconds and all, is taken", () => {
    expect(page).toContain("{{ now().isoformat() }}")
    expect(parseClock("2026-12-06T10:25:00.123456+01:00")).not.toBeNull()
  })
})
