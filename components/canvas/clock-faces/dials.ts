/**
 * The six dials after the gauge styles (docs/2026-12-06-clock.md, table in
 * decision 13; artifact «Uhrenkabinett»): Pressure («Messing»), Roadster,
 * Cockpit, Rally («Rallye»), Engraving («Gravur») and Blue/red («Blau/Rot»),
 * each in its gauge's colours and typeface. The artifact's SVG in its
 * 200-unit box, numbers for numbers; its date overlays (HTML at 280 px)
 * divided by 1.4.
 */
import { circle, e8, hex565, poly, softTable } from "@/lib/instrument-needles"
import type { NeedleLayer } from "@/lib/needle-raster"
import type { ClockProps } from "@/lib/clock"
import { dialTicks, disc, grown, numerals, pathPoly, ring, strokeRect, type ClockFaceDef, type ClockHand, type ClockTextLayout, type Ctx } from "./common"

const FELL = (px: number) => `400 ${px}px "Schaltli IM Fell English", serif`
const PLAYFAIR_ITALIC = (px: number) => `italic 400 ${px}px "Schaltli Playfair Display", serif`
const OSWALD = (weight: number) => (px: number) => `${weight} ${px}px "Schaltli Oswald", sans-serif`
const SAIRA = (px: number) => `400 ${px}px "Schaltli Saira", sans-serif`
const MONO = (px: number) => `400 ${px}px "Schaltli Share Tech Mono", monospace`

const turn = (size: number, points: [number, number][], color: string, extra: Partial<NeedleLayer> = {}): NeedleLayer => ({
  motion: "rotate",
  shapes: [poly(points, size)],
  color: hex565(color),
  alpha: 256,
  ...extra,
})
const fixed = (size: number, r: number, color: string, rIn = 0): NeedleLayer => ({ motion: "static", shapes: [circle(100, 100, r, size, rIn)], color: hex565(color), alpha: 256 })

/** The three hands, the cap on the last one drawn. */
function three(size: number, p: Pick<ClockProps, "showSeconds">, hour: NeedleLayer[], minute: NeedleLayer[], second: NeedleLayer[], cap: NeedleLayer[]): ClockHand[] {
  const pivot = { x: e8(100, size), y: e8(100, size) }
  const out: ClockHand[] = [
    { source: "hour", needle: { pivot, layers: hour } },
    { source: "minute", needle: { pivot, layers: minute } },
  ]
  if (p.showSeconds) out.push({ source: "second", needle: { pivot, layers: second } })
  out[out.length - 1].needle.layers.push(...cap)
  return out
}

const date = (pattern: string, x: number, y: number, px: number, font: (px: number) => string, color: string): ClockTextLayout => ({
  pattern,
  none: "",
  x,
  y,
  px,
  align: "center",
  font,
  color,
  glow: 0,
})

// ---- Pressure: brass ring, cream face, the date in a window at three ----

function paintPressure(ctx: Ctx, p: ClockProps) {
  const brass = ctx.createLinearGradient(0, 0, 200, 200)
  brass.addColorStop(0, "#f7e3a1")
  brass.addColorStop(0.35, "#b8862f")
  brass.addColorStop(0.6, "#f2d27c")
  brass.addColorStop(1, "#7d5419")
  disc(ctx, 99, brass)
  disc(ctx, 91, "#6b4a17")
  const face = ctx.createRadialGradient(90, 80, 0, 90, 80, 140)
  face.addColorStop(0, "#fbf6e9")
  face.addColorStop(1, "#e3d2a8")
  disc(ctx, 89.5, face)
  dialTicks(ctx, 86, { len: 4, width: 0.8, color: "#2b2116" }, { len: 10, width: 2.4, color: "#2b2116" })
  numerals(ctx, 69, FELL(15), "#2b2116", String, (h) => h === 3 && p.showDate)
  ctx.save()
  ctx.font = `italic 400 8px "Schaltli IM Fell English", serif`
  ctx.fillStyle = "#6b5434"
  ctx.textAlign = "center"
  ctx.textBaseline = "alphabetic"
  ctx.fillText("schaltli", 100, 64)
  ctx.restore()
  if (p.showDate) {
    ctx.fillStyle = "#ffffff"
    ctx.fillRect(149, 92, 23, 16)
    ctx.strokeStyle = "#8a6a3a"
    ctx.lineWidth = 1
    ctx.strokeRect(149, 92, 23, 16)
  }
  // The glass's reflection.
  ctx.save()
  ctx.globalAlpha = 0.28
  ctx.fillStyle = "#ffffff"
  ctx.fill(new Path2D("M28 78A74 74 0 0 1 140 34A86 86 0 0 0 28 78Z"))
  ctx.restore()
}

export const PRESSURE: ClockFaceDef = {
  paint: paintPressure,
  hands: (size, p) =>
    three(
      size,
      p,
      [turn(size, pathPoly("M97.2 110L98.2 68Q92.5 62 100 50Q107.5 62 101.8 68L102.8 110Z"), "#1d160e")],
      [turn(size, pathPoly("M98.3 112L99.2 30L100 22L100.8 30L101.7 112Z"), "#1d160e")],
      [
        turn(size, strokeRect(100, 124, 22, 1), "#a8261b"),
        { motion: "rotate", shapes: [circle(100, 118, 3.4, size)], color: hex565("#a8261b"), alpha: 256 },
      ],
      [fixed(size, 4.5, "#c79a45"), fixed(size, 1.4, "#3a2a10")],
    ),
  texts: (p) => (p.showDate ? [date("{d}", 160.5, 100, 11, FELL, "#2b2116")] : []),
}

// ---- Roadster: chrome ring, black face, cream numerals ----

function paintRoadster(ctx: Ctx, p: ClockProps) {
  const chrome = ctx.createLinearGradient(0, 0, 0, 200)
  chrome.addColorStop(0, "#fafafa")
  chrome.addColorStop(0.45, "#8d8f93")
  chrome.addColorStop(0.55, "#5c5e62")
  chrome.addColorStop(1, "#e4e5e7")
  disc(ctx, 99, chrome)
  disc(ctx, 92, "#0c0c0c")
  disc(ctx, 90, "#141414")
  dialTicks(ctx, 87, { len: 3, width: 0.7, color: "#efe6cf" }, { len: 8, width: 2, color: "#efe6cf" })
  numerals(ctx, 69, OSWALD(500)(16), "#efe6cf", String)
  ctx.save()
  ctx.font = OSWALD(500)(7)
  ctx.fillStyle = "#b9b09a"
  ctx.textAlign = "center"
  ctx.textBaseline = "alphabetic"
  ctx.letterSpacing = "3px"
  ctx.fillText("ZEIT", 101.5, 66)
  ctx.restore()
  if (p.showDate) {
    ctx.fillStyle = "#050505"
    ctx.fillRect(88, 128, 24, 15)
    ctx.strokeStyle = "#9a9a9a"
    ctx.lineWidth = 0.8
    ctx.strokeRect(88, 128, 24, 15)
  }
}

export const ROADSTER: ClockFaceDef = {
  paint: paintRoadster,
  hands: (size, p) =>
    three(
      size,
      p,
      [turn(size, pathPoly("M97.8 112L97.8 64L100 57L102.2 64L102.2 112Z"), "#efe6cf")],
      [turn(size, pathPoly("M98.7 114L98.7 30L100 23L101.3 30L101.3 114Z"), "#efe6cf")],
      [turn(size, strokeRect(100, 126, 20, 1), "#e0442b"), fixed(size, 3, "#e0442b")],
      [fixed(size, 5.3, "#9a9a9a"), fixed(size, 4.3, "#0c0c0c")],
    ),
  texts: (p) => (p.showDate ? [date("{dd}", 100, 135.5, 10, OSWALD(500), "#efe6cf")] : []),
}

// ---- Cockpit: a square plate with four screws, 24-hour inner ring ----

function paintCockpit(ctx: Ctx, p: ClockProps) {
  ctx.fillStyle = "#232427"
  ctx.beginPath()
  ctx.roundRect(1, 1, 198, 198, 20)
  ctx.fill()
  for (const [x, y] of [
    [16, 16],
    [184, 16],
    [16, 184],
    [184, 184],
  ]) {
    disc(ctx, 5.5, "#3a3b3f", x, y)
    ctx.beginPath()
    ctx.moveTo(x - 3.5, y + 1.5)
    ctx.lineTo(x + 3.5, y - 1.5)
    ctx.strokeStyle = "#1a1b1d"
    ctx.lineWidth = 1.2
    ctx.stroke()
  }
  disc(ctx, 91, "#08090a")
  disc(ctx, 88, "#141517")
  dialTicks(ctx, 85, { len: 3, width: 0.8, color: "#e9e9e2" }, { len: 9, width: 2.8, color: "#e9e9e2" })
  numerals(ctx, 66, OSWALD(700)(17), "#f2f2ea", String, (h) => h === 3 && p.showDate)
  numerals(ctx, 46, OSWALD(500)(7), "#8d9096", (h) => String(h === 12 ? 24 : h + 12))
  if (p.showDate) {
    ctx.fillStyle = "#000000"
    ctx.fillRect(152, 92, 25, 16)
    ctx.strokeStyle = "#55575c"
    ctx.lineWidth = 1
    ctx.strokeRect(152, 92, 25, 16)
  }
}

const COCKPIT_HOUR = pathPoly("M96.4 110L96.4 70L100 56L103.6 70L103.6 110Z")
const COCKPIT_MINUTE = pathPoly("M97.5 112L97.5 36L100 22L102.5 36L102.5 112Z")

export const COCKPIT: ClockFaceDef = {
  paint: paintCockpit,
  hands: (size, p) =>
    three(
      size,
      p,
      [turn(size, grown(COCKPIT_HOUR, 0.4), "#000000"), turn(size, COCKPIT_HOUR, "#eef2e2")],
      [turn(size, grown(COCKPIT_MINUTE, 0.4), "#000000"), turn(size, COCKPIT_MINUTE, "#eef2e2")],
      [turn(size, strokeRect(100, 124, 22, 0.9), "#f2f2ea"), turn(size, strokeRect(100, 34, 22, 1.8), "#e5352b")],
      [fixed(size, 5.5, "#5a5c60"), fixed(size, 4.5, "#000000")],
    ),
  texts: (p) => (p.showDate ? [date("{dd}", 164.5, 100, 10.5, OSWALD(700), "#f2f2ea")] : []),
}

// ---- Rally: white face, red minute ring, orange seconds ----

function paintRally(ctx: Ctx, p: ClockProps) {
  disc(ctx, 99, "#111111")
  ring(ctx, 93.5, "#d8261c", 2.2)
  disc(ctx, 91, "#f5f4ef")
  dialTicks(ctx, 89, { len: 4, width: 1, color: "#111111" }, { len: 9, width: 3.2, color: "#111111" })
  numerals(ctx, 75, OSWALD(700)(7.5), "#d8261c", (h) => (h === 12 ? "60" : String(h * 5).padStart(2, "0")))
  numerals(ctx, 57, OSWALD(700)(17), "#111111", String)
  if (p.showDate) {
    ctx.fillStyle = "#111111"
    ctx.beginPath()
    ctx.roundRect(86, 126, 28, 14, 1.5)
    ctx.fill()
  }
}

export const RALLY: ClockFaceDef = {
  paint: paintRally,
  hands: (size, p) =>
    three(
      size,
      p,
      [turn(size, pathPoly("M96.8 108H103.2V62H96.8Z"), "#111111"), turn(size, pathPoly("M99.2 96H100.8V66H99.2Z"), "#f5f4ef")],
      [turn(size, pathPoly("M97.6 110H102.4V26H97.6Z"), "#111111"), turn(size, pathPoly("M99.3 98H100.7V30H99.3Z"), "#f5f4ef")],
      [turn(size, strokeRect(100, 128, 14, 1.6), "#ff5a1f"), turn(size, pathPoly("M96.5 118H103.5V127H96.5Z"), "#ff5a1f")],
      [fixed(size, 4.4, "#ff5a1f"), fixed(size, 1.6, "#111111")],
    ),
  texts: (p) => (p.showDate ? [date("{wd} {d}", 100, 133, 8.5, OSWALD(700), "#ff6a2b")] : []),
}

// ---- Engraving: black and white, a hatched bezel, Roman numerals turned with the dial ----

const ROMAN = ["", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"]

function paintEngraving(ctx: Ctx) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(100, 100, 98.5, 0, Math.PI * 2)
  ctx.fillStyle = "#ffffff"
  ctx.fill()
  ctx.clip()
  // The hatch: lines at 45°, 3 units apart.
  ctx.beginPath()
  for (let k = -200; k <= 400; k += 3 * Math.SQRT2) {
    ctx.moveTo(k, 0)
    ctx.lineTo(k - 200, 200)
  }
  ctx.strokeStyle = "#000000"
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.restore()
  ring(ctx, 98.5, "#000000", 2)
  disc(ctx, 88, "#ffffff")
  ring(ctx, 88, "#000000", 1.2)
  ring(ctx, 84, "#000000", 0.6)
  ring(ctx, 79, "#000000", 0.6)
  ctx.save()
  ticks60(ctx)
  ctx.restore()
  numerals(ctx, 66, FELL(13), "#000000", (h) => ROMAN[h], () => false, true)
}

function ticks60(ctx: Ctx) {
  ctx.beginPath()
  for (let i = 0; i < 60; i++) {
    const a = ((i * 6 - 90) * Math.PI) / 180
    ctx.moveTo(100 + 84 * Math.cos(a), 100 + 84 * Math.sin(a))
    ctx.lineTo(100 + 79 * Math.cos(a), 100 + 79 * Math.sin(a))
  }
  ctx.strokeStyle = "#000000"
  ctx.lineWidth = 0.6
  ctx.stroke()
}

/** A ring about (100, cy) on a hand: its outline as the artifact strokes it. */
const handRing = (size: number, cy: number, r: number, width: number): NeedleLayer => ({
  motion: "rotate",
  shapes: [circle(100, cy, r + width / 2, size, r - width / 2)],
  color: 0,
  alpha: 256,
})

export const ENGRAVING: ClockFaceDef = {
  paint: paintEngraving,
  hands: (size, p) =>
    three(
      size,
      p,
      [turn(size, strokeRect(100, 112, 71, 2), "#000000"), turn(size, strokeRect(100, 59, 51, 2), "#000000"), handRing(size, 65, 5.5, 1.6)],
      [turn(size, strokeRect(100, 114, 47, 1.4), "#000000"), turn(size, strokeRect(100, 37, 24, 1.4), "#000000"), handRing(size, 42, 4.5, 1.3)],
      [turn(size, strokeRect(100, 124, 22, 0.6), "#000000")],
      [fixed(size, 3, "#000000")],
    ),
  texts: (p) => (p.showDate ? [date("{long}", 100, 131.4, 8, PLAYFAIR_ITALIC, "#000000")] : []),
}

// ---- Blue/red: blue glowing dial, red hands, an LCD window for the date ----

function paintBlueRed(ctx: Ctx, p: ClockProps) {
  const bezel = ctx.createLinearGradient(0, 0, 0, 200)
  bezel.addColorStop(0, "#3a3d44")
  bezel.addColorStop(1, "#16181c")
  disc(ctx, 99, bezel)
  disc(ctx, 92, "#06070a")
  ctx.save()
  ctx.shadowColor = "#5fb0ff"
  ctx.shadowBlur = 2.8
  dialTicks(ctx, 88, { len: 3.5, width: 0.9, color: "#5fb0ff" }, { len: 9, width: 2.6, color: "#7cc0ff" })
  numerals(ctx, 69, SAIRA(15), "#8ccaff", String)
  ctx.restore()
  if (p.showDate) {
    ctx.fillStyle = "#93a088"
    ctx.beginPath()
    ctx.roundRect(76, 126, 48, 19, 2)
    ctx.fill()
    ctx.strokeStyle = "#2c2f34"
    ctx.lineWidth = 1.4
    ctx.stroke()
  }
}

const RED_GLOW = (size: number) => softTable(110, Math.max(1, Math.round((2 * size) / 200)))
const BLUERED_HOUR = pathPoly("M97 112L98.6 62L100 56L101.4 62L103 112Z")
const BLUERED_MINUTE = pathPoly("M97.8 114L99.2 28L100 22L100.8 28L102.2 114Z")

export const BLUERED: ClockFaceDef = {
  paint: paintBlueRed,
  hands: (size, p) =>
    three(
      size,
      p,
      [turn(size, BLUERED_HOUR, "#ff2a1a", { soft: RED_GLOW(size) }), turn(size, BLUERED_HOUR, "#ff2a1a")],
      [turn(size, BLUERED_MINUTE, "#ff2a1a", { soft: RED_GLOW(size) }), turn(size, BLUERED_MINUTE, "#ff2a1a")],
      [turn(size, strokeRect(100, 120, 24, 0.9), "#ff4a3a")],
      [fixed(size, 11.6, "#34373d"), fixed(size, 10.4, "#15171b")],
    ),
  texts: (p) => (p.showDate ? [date("{short}", 100, 135.5, 12.5, MONO, "#1b2316")] : []),
}
