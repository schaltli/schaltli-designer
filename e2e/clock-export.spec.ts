import { test, expect } from "@playwright/test"
import JSZip from "jszip"
import { clockFeature } from "../lib/clock-export"
import { DATE_NAMES } from "../lib/clock-time"
import { planDeploy } from "../lib/deploy-plan"

// A Clock leaves the designer for a device (docs/device-contract.md §2.17,
// tasks/clock-todo.md C6): the face as an S565 file named by its content,
// the hands each with its source, the texts with their strip and pattern,
// the project's date names.

function project(lang?: string) {
  const clock = (id: string, x: number, props: Record<string, any> = {}) => ({
    id,
    type: "clock",
    zIndex: 1,
    x,
    y: 20,
    width: 160,
    height: 160,
    properties: { style: "modern", ...props },
  })
  return {
    name: "clock-export",
    screenWidth: 480,
    screenHeight: 480,
    settings: { colorDepth: "24bit", ...(lang ? { dateLanguage: lang } : {}) },
    fonts: [],
    assets: [],
    topics: [],
    hardwareButtons: [],
    screens: [
      {
        id: "s1",
        name: "One",
        backgroundColor: "#ffffff",
        objects: [clock("c1", 20), clock("c2", 200), clock("c3", 20, { showSeconds: true, showDate: true })],
      },
    ],
  }
}

test("a clock carries its face, its hands with their sources, its texts; the project its date names", async ({ page }) => {
  await page.goto("/test-render")
  await page.waitForFunction(() => (window as any).__testRenderReady === true)
  const zipBase64: string = await page.evaluate((p) => (window as any).__buildDeviceZipForTest(p), project("fr"))
  const zip = await JSZip.loadAsync(Buffer.from(zipBase64, "base64"))
  const json = JSON.parse(await zip.file("project.json")!.async("string"))
  const objects: any[] = json.screens.find((s: any) => s.id === "s1").objects
  const byId = (id: string) => objects.find((o) => o.id === id)

  expect(json.dateNames).toEqual(DATE_NAMES.fr)

  const c1 = byId("c1")
  expect(c1.properties.style).toBe("modern")
  expect(c1.clock.style).toBe("modern")
  expect(c1.clock.seconds).toBe(false)
  expect(c1.clock.hands.map((h: any) => h.source)).toEqual(["hour", "minute"])
  // The pivot of a 160 px dial: (100, 100) of 200 units, in eighths.
  expect(c1.clock.hands[0].needle.pivot).toEqual({ x: 640, y: 640 })
  expect(c1.clock.texts).toEqual([])
  expect(byId("c2").clock.face, "two identical clocks share one face").toBe(c1.clock.face)

  const c3 = byId("c3")
  expect(c3.clock.seconds).toBe(true)
  expect(c3.clock.hands.map((h: any) => h.source)).toEqual(["hour", "minute", "second"])
  // The cap rides on the last hand drawn.
  expect(c3.clock.hands[2].needle.layers.some((l: any) => l.motion === "static")).toBe(true)
  expect(c3.clock.texts).toHaveLength(1)
  const date = c3.clock.texts[0]
  expect(date.pattern).toBe("{wd} {d}")
  expect(date.none).toBe("")
  // French days in the strip: «sam» needs its letters, «dim» an i.
  for (const ch of "samdi0123456789") expect(date.chars).toContain(ch)
  const strip = await zip.file(date.glyphs)!.async("uint8array")
  expect(Array.from(strip.slice(0, 5))).toEqual([0x53, 0x41, 0x30, 0x38, 1])

  const face = await zip.file(c1.clock.face)!.async("uint8array")
  expect(Array.from(face.slice(0, 5))).toEqual([0x53, 0x35, 0x36, 0x35, 1])
  expect([face[5] | (face[6] << 8), face[7] | (face[8] << 8)]).toEqual([160, 160])
})

test("a project without a clock carries no date names", async ({ page }) => {
  await page.goto("/test-render")
  await page.waitForFunction(() => (window as any).__testRenderReady === true)
  const p = project()
  p.screens[0].objects = []
  const zipBase64: string = await page.evaluate((q) => (window as any).__buildDeviceZipForTest(q), p)
  const json = JSON.parse(await (await JSZip.loadAsync(Buffer.from(zipBase64, "base64"))).file("project.json")!.async("string"))
  expect(json.dateNames).toBeUndefined()
})

test("a device without the feature is told which objects it cannot show", () => {
  const need = clockFeature(project())!
  expect(need).toEqual({ feature: "clock", label: "clocks (3)" })
  const plan = planDeploy({
    device: { name: "Knob", platform: "firmware", online: true, firmwareBuild: "fw-2026.12.01.1" },
    needs: [],
    unsupportedFeatures: [need],
  })
  expect(plan.kind).toBe("blocked")
  expect((plan as any).reason).toContain("clocks (3)")
  expect(clockFeature({ screens: [{ objects: [{ type: "gauge", properties: {} }] }] })).toBeNull()
})

test("the Android bundle carries the same clock, face and strips as PNGs", async ({ page }) => {
  await page.goto("/test-render")
  await page.waitForFunction(() => (window as any).__testRenderReady === true)
  const zipBase64: string = await page.evaluate((p) => (window as any).__buildAndroidZipForTest(p), project())
  const zip = await JSZip.loadAsync(Buffer.from(zipBase64, "base64"))
  const json = JSON.parse(await zip.file("project.json")!.async("string"))
  expect(json.dateNames).toEqual(DATE_NAMES.de)
  const objects: any[] = json.screens.find((s: any) => s.id === "s1").objects
  const c3 = objects.find((o) => o.id === "c3")
  expect(c3.clock.face).toMatch(/^assets\/faces\/[0-9a-f]{8}\.png$/)
  expect(c3.clock.texts[0].glyphs).toMatch(/^assets\/faces\/glyphs-[0-9a-f]{8}\.png$/)
  expect(c3.clock.hands.map((h: any) => h.source)).toEqual(["hour", "minute", "second"])
  const png = await zip.file(c3.clock.face)!.async("uint8array")
  expect(Array.from(png.slice(1, 4))).toEqual([0x50, 0x4e, 0x47])
})
