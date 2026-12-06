/**
 * Modern (docs/2026-12-06-clock.md; artifact «Uhrenkabinett», «Modern»): a
 * dark dial with strokes for the minutes and hours, white hands, the
 * seconds hand the only colour. A style of its own, no gauge behind it.
 */
import { circle, hex565, poly } from "@/lib/instrument-needles"
import type { NeedleLayer } from "@/lib/needle-raster"
import { e8 } from "@/lib/instrument-needles"
import { strokeHand, ticks, type ClockFaceDef, type ClockHand, type Ctx } from "./common"

const DIAL = "#0d0f13"
const RIM = "#2a2e36"
const MINOR = "#4a505c"
const INK = "#e8ebf0"
const BLUE = "#3d8bff"

function paint(ctx: Ctx) {
  ctx.beginPath()
  ctx.arc(100, 100, 99, 0, Math.PI * 2)
  ctx.fillStyle = DIAL
  ctx.fill()
  ctx.lineWidth = 1.2
  ctx.strokeStyle = RIM
  ctx.stroke()
  ticks(ctx, 100, 100, 90, 3, 60, (i) => i % 5 !== 0)
  ctx.lineWidth = 0.9
  ctx.strokeStyle = MINOR
  ctx.stroke()
  ticks(ctx, 100, 100, 90, 11, 12)
  ctx.lineWidth = 2.6
  ctx.lineCap = "round"
  ctx.strokeStyle = INK
  ctx.stroke()
  ctx.lineCap = "butt"
}

function hand(size: number, y0: number, y1: number, width: number, color: string): NeedleLayer {
  const s = strokeHand(100, y0, y1, width)
  return {
    motion: "rotate",
    shapes: [poly(s.body, size), ...s.ends.map(([x, y, r]) => circle(x, y, r, size))],
    color: hex565(color),
    alpha: 256,
  }
}

function hands(size: number, p: { showSeconds: boolean }): ClockHand[] {
  const pivot = { x: e8(100, size), y: e8(100, size) }
  const cap: NeedleLayer[] = [
    { motion: "static", shapes: [circle(100, 100, 4, size)], color: hex565(BLUE), alpha: 256 },
    { motion: "static", shapes: [circle(100, 100, 1.5, size)], color: hex565(DIAL), alpha: 256 },
  ]
  const out: ClockHand[] = [
    { source: "hour", needle: { pivot, layers: [hand(size, 104, 58, 6, INK)] } },
    { source: "minute", needle: { pivot, layers: [hand(size, 106, 26, 4, INK)] } },
  ]
  if (p.showSeconds) out.push({ source: "second", needle: { pivot, layers: [hand(size, 118, 18, 1.3, BLUE)] } })
  out[out.length - 1].needle.layers.push(...cap)
  return out
}

export const MODERN: ClockFaceDef = {
  paint,
  hands,
  texts: (p) =>
    p.showDate
      ? [
          {
            pattern: "{wd} {d}",
            none: "",
            x: 100,
            y: 134.4,
            px: 10.5,
            align: "center",
            font: (px) => `400 ${px}px "Schaltli Saira", sans-serif`,
            color: "#a4adbc",
            glow: 0,
          },
        ]
      : [],
}
