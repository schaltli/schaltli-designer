/**
 * A clock's static layer, baked at the object's pixel size and kept
 * (docs/2026-12-06-clock.md, «Two layers»), with its hands and texts at that
 * size: what the editor, the reference render and the export all take, so a
 * face's pixels are one picture everywhere and only hands and texts are drawn
 * per second.
 *
 * Keyed by everything that shows: style, size, the options, the date
 * language, the screen colour edge pixels mix into, the colour depth.
 */
import { clockAspect, normalizeClock, type ClockProps, type ClockStyle } from "@/lib/clock"
import { dateNames, type DateLanguage, type DateNames } from "@/lib/clock-time"
import { instrumentFontsReady } from "@/lib/instrument-fonts"
import { greyFace, hexToRgb, isGreyDepth } from "@/lib/instrument-bake"
import { grey565, greyNeedle, hex565 } from "@/lib/instrument-needles"
import { bakeReadoutStrip, type ReadoutDescription, type ReadoutStrip } from "@/lib/instrument-readout"
import { settle565 } from "@/components/canvas/instrument-faces/common"
import type { ClockFaceDef, ClockHand, ClockTextLayout } from "@/components/canvas/clock-faces/common"
import { MODERN } from "@/components/canvas/clock-faces/modern"
import { VFD } from "@/components/canvas/clock-faces/vfd"
import { FLIP } from "@/components/canvas/clock-faces/flip"
import { BLUERED, COCKPIT, ENGRAVING, PRESSURE, RALLY, ROADSTER } from "@/components/canvas/clock-faces/dials"
import type { FlipCard } from "@/lib/flip-raster"

/** The styles drawn as a face; the others are drawn as text (Text) or not yet. */
const FACES: Partial<Record<ClockStyle, ClockFaceDef>> = {
  modern: MODERN,
  vfd: VFD,
  flip: FLIP,
  pressure: PRESSURE,
  roadster: ROADSTER,
  cockpit: COCKPIT,
  rally: RALLY,
  engraving: ENGRAVING,
  bluered: BLUERED,
}

export function hasClockFace(style: ClockStyle): boolean {
  return Boolean(FACES[style])
}

/** A text on the baked face, ready to draw: its pattern, its strip and where it goes. */
export interface BakedClockText {
  pattern: string
  none: string
  desc: Omit<ReadoutDescription, "glyphs" | "decimals">
  strip: ReadoutStrip
  /** A flip text's card (lib/flip-raster.ts), in the object's pixels. */
  card?: FlipCard
}

export interface BakedClock {
  canvas: HTMLCanvasElement
  key: string
  props: ClockProps
  hands: ClockHand[]
  texts: BakedClockText[]
}

/**
 * Every character a text with `pattern` can show in a language: its own
 * literal characters, the digits, the dash of «no time», and the names its
 * tokens can stand for. In the order first seen, each once.
 */
export function clockChars(pattern: string, names: DateNames, none = ""): string {
  const seen = new Set<string>()
  const add = (s: string) => {
    for (const ch of s) seen.add(ch)
  }
  add("0123456789")
  add(none)
  const expand = (p: string, depth: number) => {
    add(p.replace(/\{[A-Za-z]+\}/g, ""))
    for (const m of p.matchAll(/\{([A-Za-z]+)\}/g)) {
      const t = m[1]
      if (t === "wd") names.dayShort.forEach(add)
      else if (t === "WD") names.dayLong.forEach(add)
      else if (t === "wdU") names.dayShortUpper.forEach(add)
      else if (t === "mon") names.monthShort.forEach(add)
      else if (t === "MON") names.monthLong.forEach(add)
      else if (t === "monU") names.monthShortUpper.forEach(add)
      else if (depth < 2 && (t === "short" || t === "medium" || t === "long")) expand(names[t], depth + 1)
    }
  }
  expand(pattern, 0)
  return [...seen].join("")
}

const cache = new Map<string, BakedClock>()
const strips = new Map<string, ReadoutStrip>()
const CACHE_LIMIT = 32

function bakeText(t: ClockTextLayout, k: number, names: DateNames, grey: boolean): BakedClockText {
  const px = Math.max(6, Math.round(t.px * k))
  const font = t.font(px)
  const glow = Math.round(t.glow * k * 10) / 10
  const chars = clockChars(t.pattern, names, t.none)
  const key = `${font}|${glow}|${chars}`
  let strip = strips.get(key)
  if (!strip) {
    strip = bakeReadoutStrip(font, px, glow, chars)
    strips.set(key, strip)
  }
  return {
    pattern: t.pattern,
    none: t.none,
    strip,
    desc: {
      chars,
      cells: strip.cells,
      pad: strip.pad,
      height: strip.height,
      x: Math.round(t.x * k),
      y: Math.round(t.y * k - strip.height / 2),
      align: t.align,
      color: grey ? grey565(hex565(t.color)) : hex565(t.color),
    },
    ...(t.card
      ? {
          card: {
            x: Math.round(t.card.x * k),
            y: Math.round(t.card.y * k),
            w: Math.round(t.card.w * k),
            h: Math.round(t.card.h * k),
            top: grey ? grey565(hex565(t.card.top)) : hex565(t.card.top),
            bottom: grey ? grey565(hex565(t.card.bottom)) : hex565(t.card.bottom),
            line: grey ? grey565(hex565(t.card.line)) : hex565(t.card.line),
          },
        }
      : {}),
  }
}

/**
 * The baked clock `width` × `height` on a screen of colour `ground`, or null
 * for a style without a face, or while the typefaces load (`onReady` asks
 * for a redraw then).
 */
export function bakedClock(
  properties: Record<string, any> | undefined,
  width: number,
  height: number,
  ground: string,
  lang: DateLanguage | string | undefined,
  onReady?: () => void,
  colorDepth = "24bit",
): BakedClock | null {
  const props = normalizeClock(properties)
  const def = FACES[props.style]
  if (!def) return null
  if (!instrumentFontsReady(onReady)) return null
  const w = Math.max(1, Math.round(width))
  const aspect = clockAspect(props) ?? w / Math.max(1, height)
  const h = Math.max(1, Math.round(w / aspect))
  const names = dateNames(lang)
  const key = JSON.stringify([props, w, h, ground, names.short, names.dayShort[0], colorDepth])
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  const k = w / 200
  ctx.save()
  ctx.scale(k, k)
  def.paint(ctx, props, 200 / aspect)
  ctx.restore()
  settle565(ctx, w, h, hexToRgb(ground))
  const grey = isGreyDepth(colorDepth)
  if (grey) greyFace(ctx, w, h)
  // E-paper shows minutes only (decision 20): no seconds hand, no seconds text.
  const shown = grey ? { ...props, showSeconds: false } : props
  const hands = def.hands(w, shown).map((hd) => (grey ? { ...hd, needle: greyNeedle(hd.needle) } : hd))
  const texts = def.texts(shown).map((t) => bakeText(t, k, names, grey))
  const baked: BakedClock = { canvas, key, props: shown, hands, texts }
  cache.set(key, baked)
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string)
  return baked
}

