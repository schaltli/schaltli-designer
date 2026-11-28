// The test pattern on the 4.3B (designer docs/2026-11-18-device-settings.md
// decision 11, issue #80; tasks/device-settings-todo.md F4): opened from the
// status screen, it shows the colour bars, the R/G/B ramps, the grey steps
// where deviceui::layoutTestPattern puts them, the big circle over all of it; every finger gets a circle in its own colour where it lies, several at
// once; a tap does not leave it, nor do fingers held a while, one finger held
// still 2 s anywhere does.
//
//   node -r ./hil/device-auth.js hil/waveshare4v3b/test-pattern.js --device 192.168.1.117 --port COM3
//
// Any board: on the PaperS3 (P1) two fingers; on the round Knob and LiliGo (K1), whose touch chips report one
// finger, one finger instead of three, and no several-held check.
//
// Driven over USB (hil/usb-touch.js), read over USB (`hil-ui`) and from
// /snapshot.bmp. A board with a project has its project erased over USB first
// (hil/usb-erase.js): the status screen is where the pattern opens from.
// Exit 2 when the board cannot be reached.

const { send, tap, hold, touch, release } = require("../usb-touch")
const { boardOf } = require("../device-settings-ui")
const { eraseProjectOverUsb } = require("../usb-erase")

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const DEVICE = opt("device", "192.168.1.117")
const PORT = opt("port", "COM3")
const BASE = `http://${DEVICE}`

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const result = (ok, what) => {
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
}

async function reachable() {
  try {
    return (await fetch(`${BASE}/api/debug`, { signal: AbortSignal.timeout(5000) })).ok
  } catch {
    return false
  }
}

function ui() {
  const line = send(PORT, "hil-ui", 4000)
  if (line === "[hil] ui none") return { page: "none", items: [] }
  try {
    return JSON.parse(line.slice("[hil] ui ".length))
  } catch {
    return null
  }
}
const item = (page, label) => page?.items.find((i) => i.label === label)
const middle = (i) => [i.x + Math.floor(i.w / 2), i.y + Math.floor(i.h / 2)]

async function snapshot() {
  const r = await fetch(`${BASE}/snapshot.bmp`, { signal: AbortSignal.timeout(30000) })
  return Buffer.from(await r.arrayBuffer())
}
function pixelOf(bmp, x, y) {
  const offset = bmp.readUInt32LE(10)
  const width = bmp.readInt32LE(18)
  const height = bmp.readInt32LE(22)
  const rowBytes = Math.ceil((width * 3) / 4) * 4
  const row = height > 0 ? height - 1 - y : y
  const i = offset + row * rowBytes + x * 3
  return [bmp[i + 2], bmp[i + 1], bmp[i]]
}
const near = (got, want, tol = 40) => got.every((v, i) => Math.abs(v - want[i]) <= tol)
const show = (p) => `rgb(${p.join(",")})`

// The finger colours of settings/TestPattern.h, in the chip's order.
const FINGERS = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [255, 0, 255]]
// deviceui::fingerRadius(w, h): max(10, min(w, h) / 14) - 34 on the 4.3B.
let FINGER_RADIUS = 34

async function main() {
  if (!(await reachable())) {
    console.warn(`SKIPPED - ${DEVICE} unreachable (switched on? node hil/test-interface.js on)`)
    process.exit(2)
  }
  const board = await boardOf(DEVICE)
  const W = board.width, H = board.height
  FINGER_RADIUS = Math.max(10, Math.floor(Math.min(W, H) / 14))
  console.log(`  ${board.deviceId}, ${W}×${H}`)
  let page = ui()
  if (page?.page !== "main") {
    console.log(`  the settings are not open (${page?.page}): erasing the project over USB (${PORT})`)
    eraseProjectOverUsb(PORT)
    const deadline = Date.now() + 120000
    while (!(await reachable()) && Date.now() < deadline) await sleep(2000)
    await sleep(2000)
    page = ui()
  }
  if (page?.page !== "main") throw new Error(`the status screen is not open: ${page?.page}`)

  // A first touch on a dark display only wakes it: one on the title for that.
  tap(PORT, ...middle(item(page, "Schaltli is running")))
  await sleep(800)
  tap(PORT, ...middle(item(page, "Test pattern")))
  await sleep(1500)
  page = ui()
  result(page?.page === "test-pattern", `«Test pattern» opens it: ${page?.page}`)
  result(!!item(page, "Long press to go back"), "it says how to leave: «Long press to go back»")

  // --- The pattern where the layout says
  let bmp = await snapshot()
  const bars = item(page, "colour bars")
  const barColours = [[255, 255, 255], [255, 255, 0], [0, 255, 255], [0, 255, 0], [255, 0, 255], [255, 0, 0], [0, 0, 255], [0, 0, 0]]
  let barsRight = 0
  for (let i = 0; i < 8; i++) {
    const p = pixelOf(bmp, bars.x + Math.floor((bars.w * (2 * i + 1)) / 16), bars.y + Math.floor(bars.h / 2))
    if (near(p, barColours[i])) barsRight++
  }
  result(barsRight === 8, `the colour bars in their order: ${barsRight}/8`)
  ;["red", "green", "blue"].forEach((name, k) => {
    const r = item(page, `ramp ${name}`)
    const y = r.y + Math.floor(r.h / 2)
    const dark = pixelOf(bmp, r.x + 1, y)
    const bright = pixelOf(bmp, r.x + r.w - 2, y)
    const ok = dark.every((v) => v < 30) && bright[k] > 220 && bright.filter((_, j) => j !== k).every((v) => v < 30)
    result(ok, `the ${name} ramp from black to ${name}: ${show(dark)} to ${show(bright)}`)
  })
  const greys = item(page, "grey steps")
  const first = pixelOf(bmp, greys.x + 3, greys.y + Math.floor(greys.h / 2))
  const last = pixelOf(bmp, greys.x + greys.w - 4, greys.y + Math.floor(greys.h / 2))
  result(near(first, [0, 0, 0], 20) && near(last, [255, 255, 255], 20), `the grey steps from black to white: ${show(first)} to ${show(last)}`)
  // The big circle over all the rest (the user, 2026-11-27): white where it
  // crosses the colour bars, and its cross too.
  const circle = item(page, "circle")
  const cy = circle.y + Math.floor(circle.h / 2)
  const rim = [0, 1, 2].map((d) => pixelOf(bmp, circle.x + d, cy))
  result(rim.some((p) => near(p, [255, 255, 255], 20)), `the circle's rim white over the colour bars: ${rim.map(show).join(" ")}`)
  const cross = pixelOf(bmp, circle.x + Math.floor(circle.w / 2), bars.y + 4)
  result(near(cross, [255, 255, 255], 20), `its cross white over the colour bars: ${show(cross)}`)
  result(!page.items.some((i) => i.label.startsWith("box ")), "no boxes of the old built-in project any more")

  // --- Three fingers at once, each a circle in its colour where it lies
  // Where they lay on the 4.3B (150,330 / 400,240 / 650,330), scaled to the
  // panel; one in the middle on a round board (its chip reports one).
  // Two on the PaperS3 (P1): its chip reports two through M5Unified.
  const points = board.round
    ? [[W >> 1, H >> 1]]
    : board.paper
      ? [[Math.round(W * 0.3), Math.round(H * 0.69)], [Math.round(W * 0.7), Math.round(H * 0.69)]]
      : [[Math.round(W * 0.19), Math.round(H * 0.69)], [W >> 1, H >> 1], [Math.round(W * 0.81), Math.round(H * 0.69)]]
  // One finger is held by the board itself, for less than the long press:
  // held from here and lifted with hil-release it lay 2.3 s - two Python
  // starts and a snapshot - and went back to the main page (2026-11-28).
  if (board.round) hold(PORT, ...points[0], 1700)
  else touch(PORT, points)
  await sleep(board.round ? 250 : 700)
  bmp = await snapshot()
  points.forEach(([x, y], i) => {
    // The ring is three pixels wide inside the radius.
    const ring = [-1, -2, -3].map((d) => pixelOf(bmp, x + FINGER_RADIUS + d, y))
    result(ring.some((p) => near(p, FINGERS[i], 30)), `finger ${i + 1} at ${x},${y}: its circle in its colour (${ring.map(show).join(" ")})`)
  })
  // Held well past the long press, three fingers do not leave it.
  if (!board.round) {
    await sleep(2000)
    page = ui()
    result(page?.page === "test-pattern", `${points.length} fingers held 3 s do not leave it: ${page?.page}`)
    release(PORT)
  } else {
    await sleep(1600)
  }
  await sleep(400)

  // --- A tap stays, a long press goes back
  tap(PORT, W >> 1, H >> 1)
  await sleep(800)
  page = ui()
  result(page?.page === "test-pattern", `a tap does not leave it: ${page?.page}`)
  hold(PORT, W >> 1, H >> 1, 2600)
  await sleep(3400)
  page = ui()
  result(page?.page === "main", `a long press goes back to the main page: ${page?.page}`)

  console.log(failed ? "FAIL - the board's test pattern" : "PASS - the board's test pattern, its fingers and its way back")
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
