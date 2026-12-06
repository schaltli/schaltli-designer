/**
 * A Clock as a device receives it - device contract §2.17, feature `clock`
 * (docs/2026-12-06-clock.md, «Two layers»; tasks/clock-todo.md C6).
 *
 * The object keeps its properties; beside them it carries `clock`: the face,
 * baked here as a file named by its content (§2.15 «S565», the same as a
 * styled gauge's), the hands as needle descriptions each turned by a clock
 * source, and the texts as glyph strips with a pattern. The project carries
 * `dateNames` for the patterns' names. What a device does is read the time
 * (schaltli/clock), turn the hands, write the texts.
 */
import { normalizeClock, clockTextLines, type ClockTextLine } from "@/lib/clock"
import { bakedClock } from "@/lib/clock-bake"
import { dateNames, type DateLanguage, type DateNames } from "@/lib/clock-time"
import { contentHash, encodeFace565 } from "@/lib/instrument-export"
import { encodeStrip, type ReadoutStrip } from "@/lib/instrument-readout"
import type { NeedleDescription } from "@/lib/needle-raster"
import type { ClockSource } from "@/components/canvas/clock-faces/common"

export const CLOCK_FEATURE = "clock"

type Obj = { id?: string; type?: string; width?: number; height?: number; properties?: Record<string, any>; children?: Obj[] }

function clocksIn(project: { screens?: Array<{ objects?: Obj[] }> }): Obj[] {
  const out: Obj[] = []
  const walk = (objects: Obj[] | undefined) => {
    for (const o of objects ?? []) {
      if (o.type === "clock") out.push(o)
      walk(o.children)
    }
  }
  for (const s of project.screens ?? []) walk(s.objects)
  return out
}

/** What a project needs of a device for its clocks, or null where it has none (decision 21: Deploy refuses one without). */
export function clockFeature(project: { screens?: Array<{ objects?: Obj[] }> }): { feature: string; label: string } | null {
  const n = clocksIn(project).length
  return n > 0 ? { feature: CLOCK_FEATURE, label: `clocks (${n})` } : null
}

export function projectHasClock(project: { screens?: Array<{ objects?: Obj[] }> }): boolean {
  return clocksIn(project).length > 0
}

/** The names a device writes dates with, from the project's language (§2.17 `dateNames`). */
export function exportedDateNames(lang: DateLanguage | string | undefined): DateNames {
  return dateNames(lang)
}

export interface ExportedClockText {
  /** lib/clock-time.ts formatClock tokens. */
  pattern: string
  /** Shown while the device has no time. */
  none: string
  glyphs: string
  chars: string
  cells: [number, number, number][]
  pad: number
  height: number
  x: number
  y: number
  align: "right" | "center"
  color: number
  /**
   * A flip card (lib/flip-raster.ts): drawn at rest with its hinge line;
   * `transition: "flip"` makes a change flip in eight frames (Animation on).
   */
  card?: { x: number; y: number; w: number; h: number; top: number; bottom: number; line: number }
  transition?: "flip"
}

export interface ExportedClock {
  style: string
  /** Asset path of the baked face (§2.15 «S565»). */
  face: string
  /** Whether the seconds count: a redraw every second, the hands moving with them (decision 19). */
  seconds: boolean
  /** In the order drawn, after the texts. */
  hands: { source: ClockSource; needle: NeedleDescription }[]
  texts: ExportedClockText[]
  /**
   * Style Text only (no face, no hands, no strips): each line written in the
   * object's own font, colour and alignment as a Live Text is, the second a
   * line's height below the first.
   */
  lines?: ClockTextLine[]
}

type ExportFile = { name: string; data: Uint8Array }

/**
 * The `clock` block and its files for one clock on a screen of colour
 * `ground` (resolved, light). Null for anything else, a style without a
 * face, or while the typefaces load (the caller awaits them first).
 */
export function exportedClock(
  obj: Obj,
  ground: string,
  lang: DateLanguage | string | undefined,
  colorDepth = "24bit",
): { clock: ExportedClock; file: ExportFile | null; extraFiles: ExportFile[] } | null {
  if (obj.type !== "clock") return null
  const props = normalizeClock(obj.properties)
  if (props.style === "text") {
    return { clock: { style: "text", face: "", seconds: props.showSeconds, hands: [], texts: [], lines: clockTextLines(props) }, file: null, extraFiles: [] }
  }
  const baked = bakedClock(obj.properties, obj.width ?? 1, obj.height ?? 1, ground, lang, undefined, colorDepth)
  if (!baked) return null
  const data = encodeFace565(baked.canvas)
  const name = `assets/face-${contentHash(data)}.s565`
  const extraFiles: ExportFile[] = []
  const texts: ExportedClockText[] = baked.texts.map((t) => {
    const strip = encodeStrip(t.strip)
    const glyphs = `assets/glyphs-${contentHash(strip)}.a8`
    if (!extraFiles.some((f) => f.name === glyphs)) extraFiles.push({ name: glyphs, data: strip })
    const flip = t.card ? { card: t.card, ...(baked.props.animation ? { transition: "flip" as const } : {}) } : {}
    return { pattern: t.pattern, none: t.none, glyphs, ...t.desc, ...flip }
  })
  return {
    clock: { style: normalizeClock(obj.properties).style, face: name, seconds: baked.props.showSeconds, hands: baked.hands, texts },
    file: { name, data },
    extraFiles,
  }
}

async function canvasPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob: Blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("the face did not encode as PNG"))), "image/png"))
  return new Uint8Array(await blob.arrayBuffer())
}

/** A strip as a PNG for the app: white, its alpha the strip's. */
async function stripPng(strip: ReadoutStrip): Promise<Uint8Array> {
  const canvas = document.createElement("canvas")
  canvas.width = strip.width
  canvas.height = strip.height
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!
  const img = ctx.createImageData(strip.width, strip.height)
  for (let i = 0; i < strip.alpha.length; i++) {
    img.data[i * 4] = 255
    img.data[i * 4 + 1] = 255
    img.data[i * 4 + 2] = 255
    img.data[i * 4 + 3] = strip.alpha[i]
  }
  ctx.putImageData(img, 0, 0)
  return canvasPng(canvas)
}

/**
 * The same for the Android bundle: the face and the strips as PNGs under
 * `assets/faces/`, named as the board's files are; every other field as for
 * a board.
 */
export async function exportedClockPng(
  obj: Obj,
  ground: string,
  lang: DateLanguage | string | undefined,
): Promise<{ clock: ExportedClock; file: ExportFile | null; extraFiles: ExportFile[] } | null> {
  const board = exportedClock(obj, ground, lang)
  if (!board) return null
  if (!board.file) return board
  const baked = bakedClock(obj.properties, obj.width ?? 1, obj.height ?? 1, ground, lang)
  if (!baked) return null
  const name = board.clock.face.replace(/^assets\/face-/, "assets/faces/").replace(/\.s565$/, ".png")
  const extraFiles: ExportFile[] = []
  const texts = await Promise.all(
    board.clock.texts.map(async (t, i) => {
      const glyphs = t.glyphs.replace(/^assets\/glyphs-/, "assets/faces/glyphs-").replace(/\.a8$/, ".png")
      if (!extraFiles.some((f) => f.name === glyphs)) extraFiles.push({ name: glyphs, data: await stripPng(baked.texts[i].strip) })
      return { ...t, glyphs }
    }),
  )
  return { clock: { ...board.clock, face: name, texts }, file: { name, data: await canvasPng(baked.canvas) }, extraFiles }
}
