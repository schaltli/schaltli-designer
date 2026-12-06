/**
 * What every clock face is made of (docs/2026-12-06-clock.md, «Two
 * layers»): the static face painted on a Canvas 2D context in a box 200
 * units wide - the artifact «Uhrenkabinett»'s coordinates - the hands as
 * needle descriptions for lib/needle-raster.ts, turned by a clock source,
 * and the texts as glyph strips with a pattern of lib/clock-time.ts tokens.
 */
import type { ClockProps } from "@/lib/clock"
import type { NeedleDescription } from "@/lib/needle-raster"

export type Ctx = CanvasRenderingContext2D

/** Which of the time's angles turns a hand (lib/clock-time.ts clockAngles). */
export type ClockSource = "hour" | "minute" | "second"

export interface ClockHand {
  source: ClockSource
  needle: NeedleDescription
}

/** A text on the face, in the face's 200-unit box. */
export interface ClockTextLayout {
  /** lib/clock-time.ts formatClock tokens. */
  pattern: string
  /** What it shows while the display has no time: «--:--», or nothing in a date window. */
  none: string
  x: number
  /** The text's middle line. */
  y: number
  px: number
  align: "right" | "center"
  font: (px: number) => string
  color: string
  glow: number
}

export interface ClockFaceDef {
  /** Paints the static face; the context is scaled so the box is 200 units wide. */
  paint(ctx: Ctx, p: ClockProps, heightUnits: number): void
  /** The hands in the order they are drawn, for an object `size` pixels wide; the last carries the cap. */
  hands(size: number, p: ClockProps): ClockHand[]
  texts(p: ClockProps): ClockTextLayout[]
}

/** A point at `r` and `deg` (0 = up, clockwise) about (cx, cy). */
export function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
}

/** `n` radial ticks around the full circle from `r` inward by `len`, those `keep` says. */
export function ticks(ctx: Ctx, cx: number, cy: number, r: number, len: number, n: number, keep: (i: number) => boolean = () => true) {
  ctx.beginPath()
  for (let i = 0; i < n; i++) {
    if (!keep(i)) continue
    const deg = (i * 360) / n
    const [x0, y0] = polar(cx, cy, r, deg)
    const [x1, y1] = polar(cx, cy, r - len, deg)
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y1)
  }
}

/** A straight hand from y0 to y1 (y1 above the pivot) of `width`, its ends round: as the artifact's stroke-linecap. */
export function strokeHand(cx: number, y0: number, y1: number, width: number): { body: [number, number][]; ends: [number, number, number][] } {
  const h = width / 2
  return {
    body: [
      [cx - h, y0],
      [cx + h, y0],
      [cx + h, y1],
      [cx - h, y1],
    ],
    ends: [
      [cx, y0, h],
      [cx, y1, h],
    ],
  }
}
