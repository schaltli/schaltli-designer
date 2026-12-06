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
import type { ScreenObject } from "@/components/project-editor"
import { applyColorDepth } from "@/lib/color-depth"
import { designerClockNow } from "@/lib/clock"
import { bakedClock, type BakedClock } from "@/lib/clock-bake"
import { clockAngles, clockFields, dateNames, formatClock, type DateLanguage } from "@/lib/clock-time"
import { angle64Of, drawNeedle, type Rgb565Target } from "@/lib/needle-raster"
import { drawReadout } from "@/lib/instrument-readout"

export interface RenderClockOptions {
  ctx: CanvasRenderingContext2D
  obj: ScreenObject
  colorDepth?: string
  screenBackgroundColor?: string
  dateLanguage?: DateLanguage | string
  requestRedraw?: () => void
  /** Local seconds since 1970 to show, or null for «no time»; missing = designerClockNow(). */
  now?: number | null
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

/** The face with hands and texts at `now`, as RGB565 drawn into an offscreen canvas. */
export function composeClock(baked: BakedClock, ground: string, now: number | null, lang: DateLanguage | string | undefined): HTMLCanvasElement | null {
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
  for (const t of baked.texts) {
    const text = fields ? formatClock(t.pattern, fields, names) : t.none
    if (text) drawReadout(target, t.desc, t.strip, text)
  }
  if (fields) {
    const angles = clockAngles(fields, baked.props.showSeconds)
    for (const hand of baked.hands) drawNeedle(target, hand.needle, { angle64: angle64Of(angles[hand.source]), shiftX: 0, shiftY: 0 })
  }
  bctx.putImageData(img, 0, 0)
  return buffer
}

/** Draws a clock; false for a style without a face (the caller draws a placeholder). */
export function renderClock(o: RenderClockOptions): boolean {
  const ground = applyColorDepth(o.screenBackgroundColor || "#ffffff", o.colorDepth)
  const baked = bakedClock(o.obj.properties, o.obj.width, o.obj.height, ground, o.dateLanguage, o.requestRedraw, o.colorDepth)
  if (!baked) return false
  const now = o.now === undefined ? designerClockNow() : o.now
  const picture = composeClock(baked, ground, now, o.dateLanguage)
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
