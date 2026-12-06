/**
 * A Clock (docs/2026-12-06-clock.md): the baked face (lib/clock-bake.ts)
 * with its hands drawn into it by lib/needle-raster.ts - the integer code
 * every device runs - and its texts from their glyph strips, at 1:1 in an
 * offscreen canvas, then put on the canvas as one picture, as a styled
 * gauge is (render-instrument.ts).
 *
 * The time is the browser's, or the tests' fixed one (lib/clock.ts
 * designerClockNow). Without a time the dial has no hands and a digit text
 * shows its «none», as a display that has not heard schaltli/clock yet.
 */
import type { ProjectFont, ScreenObject } from "@/components/project-editor"
import type { BDFFont } from "@/lib/bdffont"
import { applyColorDepth } from "@/lib/color-depth"
import { clockTextLines, designerClockNow, normalizeClock } from "@/lib/clock"
import { bakedClock, type BakedClock } from "@/lib/clock-bake"
import { clockAngles, clockFields, dateNames, formatClock, type DateLanguage } from "@/lib/clock-time"
import { angle64Of, drawNeedle, type Rgb565Target } from "@/lib/needle-raster"
import { drawReadout } from "@/lib/instrument-readout"
import { FLIP_FRAMES, FLIP_MS, drawFlip } from "@/lib/flip-raster"
import { drawTextBox, getTextBoxHeight } from "./render-text-box"

export interface RenderClockOptions {
  ctx: CanvasRenderingContext2D
  obj: ScreenObject
  colorDepth?: string
  screenBackgroundColor?: string
  dateLanguage?: DateLanguage | string
  requestRedraw?: () => void
  /** Local seconds since 1970 to show, or null for «no time»; missing = designerClockNow(). */
  now?: number | null
  /** Style Text sets its lines in the project's fonts, as a Text. */
  fonts?: ProjectFont[]
  bdfFontCache?: Map<string, BDFFont>
}

/** One pending redraw per object: the next whole second. */
const ticking = new Map<string, ReturnType<typeof setTimeout>>()

function tickLater(id: string, redraw: (() => void) | undefined) {
  if (!redraw || ticking.has(id)) return
  const wait = 1000 - (Date.now() % 1000) + 5
  ticking.set(
    id,
    setTimeout(() => {
      ticking.delete(id)
      redraw()
    }, wait),
  )
}

/** What each flip card of the preview shows and since when it changes: by object and text. */
const flipState = new Map<string, { shown: string; prev: string; start: number }>()

/** A live preview's flip: which object, whether its cards flip, and the redraw for the next frame. */
export interface ClockFlipPreview {
  key: string
  animate: boolean
  onFrame?: () => void
}

/** The face with hands and texts at `now`, as RGB565 drawn into an offscreen canvas. */
export function composeClock(
  baked: BakedClock,
  ground: string,
  now: number | null,
  lang: DateLanguage | string | undefined,
  flip?: ClockFlipPreview,
): HTMLCanvasElement | null {
  const face = baked.canvas
  const w = face.width
  const h = face.height
  const buffer = document.createElement("canvas")
  buffer.width = w
  buffer.height = h
  const bctx = buffer.getContext("2d", { willReadFrequently: true })
  if (!bctx) return null
  bctx.drawImage(face, 0, 0)
  const img = bctx.getImageData(0, 0, w, h)
  const d = img.data
  const g = parseInt(ground.replace("#", "").slice(0, 6), 16)
  const groundPacked = ((((g >> 16) & 255) >> 3) << 11) | ((((g >> 8) & 255) >> 2) << 5) | ((g & 255) >> 3)
  const target: Rgb565Target = {
    width: w,
    height: h,
    get(x, y) {
      const i = (y * w + x) * 4
      if (d[i + 3] === 0) return groundPacked
      return ((d[i] >> 3) << 11) | ((d[i + 1] >> 2) << 5) | (d[i + 2] >> 3)
    },
    set(x, y, c) {
      const i = (y * w + x) * 4
      const r = (c >> 11) & 31
      const gg = (c >> 5) & 63
      const b = c & 31
      d[i] = (r << 3) | (r >> 2)
      d[i + 1] = (gg << 2) | (gg >> 4)
      d[i + 2] = (b << 3) | (b >> 2)
      d[i + 3] = 255
    },
  }
  const names = dateNames(lang)
  const fields = now === null ? null : clockFields(now)
  // The face as baked, for a flip card to be put back on (lib/flip-raster.ts).
  const face0 = baked.texts.some((t) => t.card) ? new Uint8ClampedArray(d) : null
  const restore = (x0: number, y0: number, x1: number, y1: number) => {
    if (!face0) return
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) {
      const a = (y * w + Math.max(0, x0)) * 4
      const b = (y * w + Math.min(w, x1)) * 4
      d.set(face0.subarray(a, b), a)
    }
  }
  let flipping = false
  baked.texts.forEach((t, i) => {
    const text = fields ? formatClock(t.pattern, fields, names) : t.none
    if (!t.card) {
      if (text) drawReadout(target, t.desc, t.strip, text)
      return
    }
    let old = text
    let frame = FLIP_FRAMES
    if (flip?.animate) {
      const k = `${flip.key}|${i}`
      const state = flipState.get(k)
      if (!state) flipState.set(k, { shown: text, prev: text, start: 0 })
      else {
        if (state.shown !== text) {
          state.prev = state.shown
          state.shown = text
          state.start = performance.now()
        }
        frame = Math.floor((performance.now() - state.start) / (FLIP_MS / FLIP_FRAMES))
        old = state.prev
        if (frame < FLIP_FRAMES - 1) flipping = true
      }
    }
    drawFlip(target, t.desc, t.strip, t.card, old, text, frame, restore)
  })
  if (flipping && flip?.onFrame) setTimeout(flip.onFrame, FLIP_MS / FLIP_FRAMES)
  if (fields) {
    const angles = clockAngles(fields, baked.props.showSeconds)
    for (const hand of baked.hands) drawNeedle(target, hand.needle, { angle64: angle64Of(angles[hand.source]), shiftX: 0, shiftY: 0 })
  }
  bctx.putImageData(img, 0, 0)
  return buffer
}

/**
 * A Clock in style Text (decisions 11, 15): its lines (lib/clock.ts
 * clockTextLines) each as a Text in the object's font, colour and
 * alignment, the second a line's height below the first - the text-box code
 * a Live Text is drawn with, which a device mirrors.
 */
export function renderClockText(o: RenderClockOptions): void {
  const fonts = o.fonts ?? []
  const lines = clockTextLines(normalizeClock(o.obj.properties))
  const now = o.now === undefined ? designerClockNow() : o.now
  const fields = now === null ? null : clockFields(now)
  const names = dateNames(o.dateLanguage)
  // A line is the font's height; without a font of the project's, the box shared among the lines.
  const hasFont = fonts.some((f) => f.id === o.obj.properties.fontId)
  const lineHeight = hasFont ? getTextBoxHeight(o.obj, fonts) : Math.max(1, Math.floor(o.obj.height / lines.length))
  lines.forEach((line, i) => {
    const text = fields ? formatClock(line.pattern, fields, names) : line.none
    drawTextBox({
      ctx: o.ctx,
      // No background of its own: the screen shows through (lib/clock-export.ts writes the same).
      obj: { ...o.obj, y: o.obj.y + i * lineHeight, height: lineHeight, properties: { ...o.obj.properties, backgroundColor: "transparent" } },
      text,
      fonts,
      isSelected: false,
      zoom: 1,
      bdfFontCache: o.bdfFontCache ?? new Map(),
      colorDepth: o.colorDepth,
      drawBorder: false,
      requestRedraw: o.requestRedraw,
    })
  })
  if (o.now === undefined) tickLater(o.obj.id, o.requestRedraw)
}

/** Draws a clock; false for a style without a face (the caller draws a placeholder). */
export function renderClock(o: RenderClockOptions): boolean {
  if (normalizeClock(o.obj.properties).style === "text") {
    renderClockText(o)
    return true
  }
  const ground = applyColorDepth(o.screenBackgroundColor || "#ffffff", o.colorDepth)
  const baked = bakedClock(o.obj.properties, o.obj.width, o.obj.height, ground, o.dateLanguage, o.requestRedraw, o.colorDepth)
  if (!baked) return false
  const now = o.now === undefined ? designerClockNow() : o.now
  // The preview flips its cards; a test's fixed picture, e-paper and «Animation» off do not.
  const animate = o.now === undefined && baked.props.animation && (o.colorDepth ?? "24bit") === "24bit"
  const picture = composeClock(baked, ground, now, o.dateLanguage, { key: o.obj.id, animate, onFrame: o.requestRedraw })
  if (picture) {
    const smoothing = o.ctx.imageSmoothingEnabled
    o.ctx.imageSmoothingEnabled = false
    o.ctx.drawImage(picture, Math.round(o.obj.x), Math.round(o.obj.y))
    o.ctx.imageSmoothingEnabled = smoothing
  }
  if (o.now === undefined) tickLater(o.obj.id, o.requestRedraw)
  return true
}

/** A style not drawn yet: its box and its name, so the object is not invisible. */
export function renderClockPlaceholder(ctx: CanvasRenderingContext2D, obj: ScreenObject, label: string) {
  ctx.save()
  ctx.strokeStyle = "#8a8f98"
  ctx.setLineDash([4, 3])
  ctx.strokeRect(obj.x + 0.5, obj.y + 0.5, obj.width - 1, obj.height - 1)
  ctx.fillStyle = "#8a8f98"
  ctx.font = "12px sans-serif"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText(label, obj.x + obj.width / 2, obj.y + obj.height / 2)
  ctx.restore()
}
