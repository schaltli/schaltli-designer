/**
 * Flip clock (docs/2026-12-06-clock.md; artifact «Uhrenkabinett»,
 * «Klappziffern»): flip cards only, as in an 80s clock radio. Hours and
 * minutes on two cards, the seconds on a small third one, the date on three
 * small cards (SO · 06 · DEZ). 200 units wide, 130 high, 170 with the date.
 * Baked: the empty cards with their two halves and the pins at the hinge.
 * Drawn live: each card's text and the hinge line over it, flipping on a
 * change (lib/flip-raster.ts).
 */
import type { ClockProps } from "@/lib/clock"
import type { ClockFaceDef, ClockTextLayout, Ctx } from "./common"

const TOP = "#232323"
const BOTTOM = "#161616"
const INK = "#f4f1ea"
const LINE = "#050505"
const PIN = "#3a3a3a"
const RADIUS = 3.6
const OSWALD = (px: number) => `700 ${px}px "Schaltli Oswald", sans-serif`

interface Card {
  pattern: string
  none: string
  x: number
  y: number
  w: number
  h: number
  px: number
}

/** The artifact's cards, in its 200-unit box, moved up so the face is as tall as they need. */
function cards(p: ClockProps): Card[] {
  const shift = p.showDate ? -19 : -25
  const out: Card[] = p.showSeconds
    ? [
        { pattern: "{HH}", none: "--", x: 16, y: 56, w: 66, h: 70, px: 54 },
        { pattern: "{mm}", none: "--", x: 88, y: 56, w: 66, h: 70, px: 54 },
        { pattern: "{ss}", none: "--", x: 160, y: 92, w: 28, h: 34, px: 24 },
      ]
    : [
        { pattern: "{HH}", none: "--", x: 26, y: 52, w: 70, h: 76, px: 58 },
        { pattern: "{mm}", none: "--", x: 104, y: 52, w: 70, h: 76, px: 58 },
      ]
  if (p.showDate) {
    out.push(
      { pattern: "{wdU}", none: "", x: 64, y: 140, w: 22, h: 16, px: 9 },
      { pattern: "{dd}", none: "", x: 89, y: 140, w: 20, h: 16, px: 9 },
      { pattern: "{monU}", none: "", x: 112, y: 140, w: 26, h: 16, px: 9 },
    )
  }
  return out.map((c) => ({ ...c, y: c.y + shift }))
}

function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function paint(ctx: Ctx, p: ClockProps) {
  for (const c of cards(p)) {
    ctx.save()
    roundedRect(ctx, c.x, c.y, c.w, c.h, RADIUS)
    ctx.clip()
    ctx.fillStyle = BOTTOM
    ctx.fillRect(c.x, c.y, c.w, c.h)
    ctx.fillStyle = TOP
    ctx.fillRect(c.x, c.y, c.w, c.h / 2)
    ctx.restore()
    // The pins the card hangs on, at the hinge's ends.
    ctx.fillStyle = PIN
    ctx.fillRect(c.x, c.y + c.h / 2 - 2.15, 1.4, 4.3)
    ctx.fillRect(c.x + c.w - 1.4, c.y + c.h / 2 - 2.15, 1.4, 4.3)
  }
}

function texts(p: ClockProps): ClockTextLayout[] {
  return cards(p).map((c) => ({
    pattern: c.pattern,
    none: c.none,
    x: c.x + c.w / 2,
    y: c.y + c.h / 2,
    px: c.px,
    align: "center",
    font: OSWALD,
    color: INK,
    glow: 0,
    card: { x: c.x, y: c.y, w: c.w, h: c.h, top: TOP, bottom: BOTTOM, line: LINE },
  }))
}

export const FLIP: ClockFaceDef = {
  paint,
  hands: () => [],
  texts,
}
