/**
 * VFD (docs/2026-12-06-clock.md; artifact «Uhrenkabinett», «VFD»): glowing
 * digits behind smoked glass, the gauge style «VFD»'s colour and typeface.
 * Twice as wide as high: the face's box is 200 × 100 units. Baked: the
 * case, the glass with its mesh, the unlit «88:88». Drawn live: the time,
 * the seconds small to the right of it, and with the date the weekday at
 * the left and the day and month at the right, above the time.
 */
import { VFD_CYAN, VFD_FONT } from "@/components/canvas/instrument-faces/vfd"
import { roundRect, withAlpha } from "@/components/canvas/instrument-faces/common"
import type { ClockProps } from "@/lib/clock"
import type { ClockFaceDef, ClockTextLayout, Ctx } from "./common"

/** Where the time stands, with and without seconds (200 × 100 units). */
const TIME = { x: 100, y: 60, px: 46 }
const TIME_WITH_SECONDS = { x: 88, y: 60, px: 42 }
const SECONDS = { x: 178, y: 67, px: 18 }
const DATE_Y = 24
const DATE_PX = 11
const GLOW = 1.6

function paint(ctx: Ctx, p: ClockProps) {
  ctx.fillStyle = "#15171a"
  roundRect(ctx, 2, 2, 196, 96, 11)
  ctx.fill()
  ctx.strokeStyle = "#2c2f34"
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = "#03100e"
  roundRect(ctx, 10, 10, 180, 80, 5)
  ctx.fill()
  // The mesh: a fine grid of dots, faint.
  ctx.fillStyle = withAlpha(VFD_CYAN, 0.07)
  for (let y = 11.5; y < 90; y += 3) for (let x = 11.5; x < 190; x += 3) ctx.fillRect(x - 0.45, y - 0.45, 0.9, 0.9)
  // The unlit segments under the time: «88:88», faintly there.
  const t = p.showSeconds ? TIME_WITH_SECONDS : TIME
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.font = VFD_FONT(t.px)
  ctx.fillStyle = withAlpha(VFD_CYAN, 0.08)
  ctx.fillText("88:88", t.x, t.y)
  if (p.showSeconds) {
    ctx.font = VFD_FONT(SECONDS.px)
    ctx.textAlign = "right"
    ctx.fillText("88", SECONDS.x, SECONDS.y)
  }
  // The glass's reflection across the top.
  ctx.beginPath()
  ctx.moveTo(12, 12)
  ctx.lineTo(188, 12)
  ctx.lineTo(188, 30)
  ctx.quadraticCurveTo(100, 22, 12, 40)
  ctx.closePath()
  ctx.fillStyle = "rgba(255,255,255,0.04)"
  ctx.fill()
}

function text(pattern: string, none: string, x: number, y: number, px: number, align: "right" | "center"): ClockTextLayout {
  return { pattern, none, x, y, px, align, font: VFD_FONT, color: VFD_CYAN, glow: GLOW }
}

function texts(p: ClockProps): ClockTextLayout[] {
  const t = p.showSeconds ? TIME_WITH_SECONDS : TIME
  const out = [text("{HH}:{mm}", "--:--", t.x, t.y, t.px, "center")]
  if (p.showSeconds) out.push(text("{ss}", "--", SECONDS.x, SECONDS.y, SECONDS.px, "right"))
  if (p.showDate) {
    out.push(text("{wdU}", "", 34, DATE_Y, DATE_PX, "center"))
    out.push(text("{dd}.{MM}.", "", 178, DATE_Y, DATE_PX, "right"))
  }
  return out
}

export const VFD: ClockFaceDef = {
  paint,
  hands: () => [],
  texts,
}
