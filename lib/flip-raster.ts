/**
 * A flip card (docs/2026-12-06-clock.md, decision 18): a text primitive with
 * `transition: "flip"` drawn on its card, at rest and in the eight frames of
 * a change. Integer arithmetic throughout, so the firmware's and the app's
 * ports land on the same pixels.
 *
 * The card's picture without text is the baked face's (rounded corners,
 * the two halves' colours, the pins at the hinge): `restore` puts it back.
 * Over it:
 *
 * - at rest: the text, then the hinge line across it;
 * - frames 0-3: the new text's upper half above the hinge, the old text's
 *   lower half below it, and over the upper half the old upper half as a
 *   flap squashed toward the hinge to 3/4, 1/2, 1/4 and nothing;
 * - frames 4-6: the new upper half, the old lower half, and over it the new
 *   lower half as a flap grown from the hinge to 1/4, 1/2, 3/4;
 * - frame 7 and after: at rest.
 *
 * No 3D: a half is only scaled in one direction (decision 18).
 */
import { readoutStart, type ReadoutDescription } from "@/lib/instrument-readout"
import { blend565 } from "@/lib/level-glow"
import type { Rgb565Target } from "@/lib/needle-raster"

/** The card in the object's pixels, and its colours as RGB565. */
export interface FlipCard {
  x: number
  y: number
  w: number
  h: number
  /** The halves' colours, which a flap is filled with. */
  top: number
  bottom: number
  /** The hinge line, one pixel across the middle, inset 2 px each side for the pins. */
  line: number
}

export const FLIP_FRAMES = 8
/** How long the eight frames take (decision 18). */
export const FLIP_MS = 300

type Readout = Pick<ReadoutDescription, "chars" | "cells" | "pad" | "height" | "x" | "y" | "align" | "color">
type Strip = { width: number; alpha: Uint8Array }

/** The row the hinge line is on: the first row of the lower half. */
export function flipHinge(card: FlipCard): number {
  return card.y + (card.h >> 1)
}

const weight = (a: number) => a + (a >> 7)

/**
 * The text's glyphs on the rows `y0 <= y < y1` of the target, each row taken
 * from the strip's row `src(y)` (in target rows; -1 draws nothing there).
 */
function drawRows(t: Rgb565Target, r: Readout, strip: Strip, text: string, y0: number, y1: number, src: (y: number) => number) {
  const col = { r: (r.color >> 11) & 31, g: (r.color >> 5) & 63, b: r.color & 31 }
  let pen = readoutStart(text, r.chars, r.cells, r.x, r.align)
  for (const ch of text) {
    const i = r.chars.indexOf(ch)
    if (i < 0) continue
    const [sx, w, advance] = r.cells[i]
    const ox = pen - r.pad
    for (let ty = Math.max(0, y0); ty < Math.min(t.height, y1); ty++) {
      const sy = src(ty) - r.y
      if (sy < 0 || sy >= r.height) continue
      for (let x = 0; x < w; x++) {
        const tx = ox + x
        if (tx < 0 || tx >= t.width) continue
        const a = weight(strip.alpha[sy * strip.width + sx + x])
        if (a <= 0) continue
        const c = t.get(tx, ty)
        const m = blend565({ r: (c >> 11) & 31, g: (c >> 5) & 63, b: c & 31 }, col, a)
        t.set(tx, ty, (m.r << 11) | (m.g << 5) | m.b)
      }
    }
    pen += advance
  }
}

function fill(t: Rgb565Target, x0: number, y0: number, x1: number, y1: number, c: number) {
  for (let y = Math.max(0, y0); y < Math.min(t.height, y1); y++) for (let x = Math.max(0, x0); x < Math.min(t.width, x1); x++) t.set(x, y, c)
}

function hingeLine(t: Rgb565Target, card: FlipCard) {
  fill(t, card.x + 2, flipHinge(card), card.x + card.w - 2, flipHinge(card) + 1, card.line)
}

/**
 * Draws a flip text: `frame` 0-6 of a change from `oldText` to `newText`,
 * 7 or more at rest (newText alone). `restore` puts the card's face back
 * first (the caller's baked face).
 */
export function drawFlip(
  t: Rgb565Target,
  r: Readout,
  strip: Strip,
  card: FlipCard,
  oldText: string,
  newText: string,
  frame: number,
  restore: (x0: number, y0: number, x1: number, y1: number) => void,
): void {
  const top = card.y
  const bottom = card.y + card.h
  const hinge = flipHinge(card)
  restore(card.x, top, card.x + card.w, bottom)
  const same = (y: number) => y
  if (frame >= FLIP_FRAMES - 1 || oldText === newText) {
    drawRows(t, r, strip, newText, top, bottom, same)
    hingeLine(t, card)
    return
  }
  drawRows(t, r, strip, newText, top, hinge, same)
  drawRows(t, r, strip, oldText, hinge, bottom, same)
  if (frame < 4) {
    // The old upper half, squashed toward the hinge.
    const h1 = hinge - top
    const fh = (h1 * (3 - frame)) >> 2
    if (fh > 0) {
      fill(t, card.x, hinge - fh, card.x + card.w, hinge, card.top)
      drawRows(t, r, strip, oldText, hinge - fh, hinge, (y) => hinge - 1 - Math.floor(((hinge - 1 - y) * h1) / fh))
    }
  } else {
    // The new lower half, grown from the hinge.
    const h2 = bottom - hinge
    const fh = (h2 * (frame - 3)) >> 2
    if (fh > 0) {
      fill(t, card.x, hinge, card.x + card.w, hinge + fh, card.bottom)
      drawRows(t, r, strip, newText, hinge, hinge + fh, (y) => hinge + Math.floor(((y - hinge) * h2) / fh))
    }
  }
  hingeLine(t, card)
}
