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
  /**
   * A flip card (decision 18): the text stands in its middle and changes by
   * flipping (lib/flip-raster.ts). In face units; colours as hex.
   */
  card?: { x: number; y: number; w: number; h: number; top: string; bottom: string; line: string }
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

/**
 * An SVG path of the artifact (absolute M, L, H, V, Q, Z; one subpath) as a
 * polygon, a quadratic curve flattened to `steps` chords.
 */
export function pathPoly(d: string, steps = 6): [number, number][] {
  const out: [number, number][] = []
  const tokens = d.match(/[MLHVQZ]|-?\d*\.?\d+/gi) ?? []
  let i = 0
  let cmd = ""
  let x = 0
  let y = 0
  const num = () => Number(tokens[i++])
  while (i < tokens.length) {
    if (/^[A-Z]$/i.test(tokens[i])) cmd = tokens[i++].toUpperCase()
    if (cmd === "Z") continue
    if (cmd === "M" || cmd === "L") {
      x = num()
      y = num()
      out.push([x, y])
    } else if (cmd === "H") {
      x = num()
      out.push([x, y])
    } else if (cmd === "V") {
      y = num()
      out.push([x, y])
    } else if (cmd === "Q") {
      const cx = num()
      const cy = num()
      const ex = num()
      const ey = num()
      for (let k = 1; k <= steps; k++) {
        const t = k / steps
        const u = 1 - t
        out.push([u * u * x + 2 * u * t * cx + t * t * ex, u * u * y + 2 * u * t * cy + t * t * ey])
      }
      x = ex
      y = ey
    } else {
      i++
    }
  }
  return out
}

/** A straight stroke from (x, y0) to (x, y1), `width` wide, its ends square (SVG's butt cap). */
export function strokeRect(x: number, y0: number, y1: number, width: number): [number, number][] {
  const h = width / 2
  return [
    [x - h, y0],
    [x + h, y0],
    [x + h, y1],
    [x - h, y1],
  ]
}

/** A polygon about x 100 grown by `d` on each side and at its two ends: an outline stroke under it. */
export function grown(points: [number, number][], d: number): [number, number][] {
  const ys = points.map(([, y]) => y)
  const top = Math.min(...ys)
  const bottom = Math.max(...ys)
  return points.map(([x, y]) => [x === 100 ? x : x + Math.sign(x - 100) * d, y === top ? y - d : y === bottom ? y + d : y])
}

/** The twelve numerals of a dial at `r` about the centre, `label(i)` for hour i (12 first), skipping those `skip` says. */
export function numerals(ctx: Ctx, r: number, font: string, color: string, label: (h: number) => string, skip: (h: number) => boolean = () => false, rotate = false) {
  ctx.save()
  ctx.font = font
  ctx.fillStyle = color
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  for (let i = 0; i < 12; i++) {
    const h = i === 0 ? 12 : i
    if (skip(h)) continue
    const [x, y] = polar(100, 100, r, i * 30)
    if (rotate) {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate((i * 30 * Math.PI) / 180)
      ctx.fillText(label(h), 0, 0)
      ctx.restore()
    } else {
      ctx.fillText(label(h), x, y)
    }
  }
  ctx.restore()
}

/** A filled circle. */
export function disc(ctx: Ctx, r: number, fill: string | CanvasGradient, cx = 100, cy = 100) {
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
}

/** A circle's outline. */
export function ring(ctx: Ctx, r: number, stroke: string, width: number, cx = 100, cy = 100) {
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.strokeStyle = stroke
  ctx.lineWidth = width
  ctx.stroke()
}

/** Minute strokes (all but the hours) and hour strokes, as the artifact draws them. */
export function dialTicks(ctx: Ctx, r: number, minor: { len: number; width: number; color: string }, major: { len: number; width: number; color: string }, majorR = r) {
  ticks(ctx, 100, 100, r, minor.len, 60, (i) => i % 5 !== 0)
  ctx.lineWidth = minor.width
  ctx.strokeStyle = minor.color
  ctx.stroke()
  ticks(ctx, 100, 100, majorR, major.len, 12)
  ctx.lineWidth = major.width
  ctx.strokeStyle = major.color
  ctx.stroke()
}
