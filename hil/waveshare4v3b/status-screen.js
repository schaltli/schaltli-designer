// The status screen on the 4.3B (designer docs/2026-11-18-device-settings.md
// decisions 2 and 5, issue #80; tasks/device-settings-todo.md F3): a board
// with no project shows the device settings' main page - «Schaltli is
// running», what to do next, its name and IP, WiFi and MQTT with their state,
// the colour frame round all four edges - and the MQTT line turns red when
// the broker cannot be reached and green again when it can.
//
// Any board: the 4" (F10), the round Knob and LiliGo (K1) and the PaperS3
// (P1), which have no colour frame - there the page is checked white just
// inside the edge.
//
//   node -r ./hil/device-auth.js hil/waveshare4v3b/status-screen.js --device 192.168.1.117 --port COM3
//   node -r ./hil/device-auth.js hil/waveshare4v3b/status-screen.js --device 192.168.1.114 --port COM4
//
// It erases the board's project over USB (hil/usb-erase.js) - a later suite
// installs whatever it needs - and moves the board to an unreachable broker
// and back (POST /api/mqtt, then a reset over USB). What the page says comes
// over USB (`hil-ui`, deviceui::describe), what it looks like from
// /snapshot.bmp. Exit 2 when the board cannot be reached.

const { execFileSync } = require("child_process")
const path = require("path")
const { send } = require("../usb-touch")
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
const UNREACHABLE = "192.0.2.1" // TEST-NET-1: never answers

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const result = (ok, what) => {
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
}

async function reachable() {
  try {
    const r = await fetch(`${BASE}/api/debug`, { signal: AbortSignal.timeout(5000) })
    return r.ok
  } catch {
    return false
  }
}

async function waitReachable(ms) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (await reachable()) return true
    await sleep(2000)
  }
  return false
}

// The open settings page, over USB.
function ui() {
  const line = send(PORT, "hil-ui", 4000)
  if (!line.startsWith("[hil] ui {")) return null
  try {
    return JSON.parse(line.slice("[hil] ui ".length))
  } catch {
    return null
  }
}

const item = (page, label) => page?.items.find((i) => i.label === label)

// Polls until `test(page)` holds or the time is up; the last page either way.
async function until(test, ms) {
  const deadline = Date.now() + ms
  let page = null
  while (Date.now() < deadline) {
    page = ui()
    if (page && test(page)) return page
    await sleep(1500)
  }
  return page
}

function resetOverUsb() {
  execFileSync(process.execPath, [path.join(__dirname, "..", "test-interface.js"), "reset", "--port", PORT], { stdio: "ignore" })
}

// A 24-bit BMP, bottom-up: the pixel at (x, y) as [r, g, b].
function pixelOf(bmp, x, y) {
  const offset = bmp.readUInt32LE(10)
  const width = bmp.readInt32LE(18)
  const height = bmp.readInt32LE(22)
  const rowBytes = Math.ceil((width * 3) / 4) * 4
  const row = height > 0 ? height - 1 - y : y
  const i = offset + row * rowBytes + x * 3
  return [bmp[i + 2], bmp[i + 1], bmp[i]]
}

const near = (got, want) => got.every((v, i) => Math.abs(v - want[i]) <= 24)

async function main() {
  if (!(await reachable())) {
    console.warn(`SKIPPED - ${DEVICE} unreachable (switched on? node hil/test-interface.js on)`)
    process.exit(2)
  }
  const board = await boardOf(DEVICE)
  const W = board.width, H = board.height
  console.log(`  ${board.deviceId}, ${W}×${H}`)

  console.log(`  erasing the project over USB (${PORT})`)
  eraseProjectOverUsb(PORT)
  if (!(await waitReachable(120000))) throw new Error("the board did not come back after its project was erased")

  // --- What the page says
  let page = await until((p) => item(p, "MQTT")?.detailTone === "good", 30000)
  result(page?.page === "main", `the settings' main page is open: ${page?.page}`)
  result(!!item(page, "Schaltli is running"), "«Schaltli is running»")
  result(!!item(page, "No project yet - build a screen in the designer and deploy it."), "what to do with no project")
  // On a round screen the name stands alone; its IP is in the WiFi entry (K1).
  // The name is its own since 2026-12-02 (docs/2026-12-02-device-name-and-
  // commands.md): `schaltli-<mac>` from the factory, or one given it - the
  // item that opens «Device name».
  result(page?.items.some((i) => i.action === "edit-name" && i.kind === "text" && (board.round ? /^[a-z0-9-]{1,31}$/.test(i.label) : / - /.test(i.label) && i.label.endsWith(` - ${DEVICE}`))),
    board.round ? "its name" : "its name and IP")
  const wifi = item(page, "WiFi")
  result(wifi?.detailTone === "good" && wifi.detail.endsWith(` - ${DEVICE}`), `WiFi green with its IP: «${wifi?.detail}»`)
  const mqtt = item(page, "MQTT")
  result(mqtt?.detailTone === "good" && / - connected$/.test(mqtt.detail), `MQTT green, connected: «${mqtt?.detail}»`)
  for (const name of ["Display", "Test pattern", "Restart"]) result(!!item(page, name), `«${name}»`)
  result(!item(page, "Close"), "no «Close» with nothing to go back to")
  const broker = (mqtt?.detail ?? "").replace(/ - connected$/, "")

  // --- What it looks like: the colour frame, the white page inside
  const r = await fetch(`${BASE}/snapshot.bmp`, { signal: AbortSignal.timeout(30000) })
  const bmp = Buffer.from(await r.arrayBuffer())
  if (board.round || board.paper) {
    // No frame on a round screen (deviceui::frameBand) nor on e-paper, whose
    // bars would be greys (P1): the page white to its edge.
    result(near(pixelOf(bmp, 3, H >> 1), [255, 255, 255]) && near(pixelOf(bmp, W >> 1, 3), [255, 255, 255]),
      `no frame on the ${board.round ? "round screen" : "e-paper"}, the page white to its edge`)
  } else {
  const bars = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255], [255, 0, 255], [255, 255, 255], [0, 0, 0]]
  // deviceui::frameBand(w, h): max(4, min(w, h) / 60); a bar six bands
  // long. Every whole bar along the top; down the left all but the last.
  const band = Math.max(4, Math.floor(Math.min(W, H) / 60))
  const seg = band * 6
  const tops = Math.floor(W / seg), lefts = Math.floor(H / seg) - 1
  let top = 0
  for (let i = 0; i < tops; i++) if (near(pixelOf(bmp, i * seg + seg / 2, band / 2), bars[i % 8])) top++
  result(top === tops, `the top edge's bars in their order: ${top}/${tops}`)
  let left = 0
  for (let i = 0; i < lefts; i++) if (near(pixelOf(bmp, band / 2, i * seg + seg / 2), bars[(i + 2) % 8])) left++
  result(left === lefts, `the left edge's bars in their order: ${left}/${lefts}`)
  // Just inside the frame, in the margin no item reaches.
  result(near(pixelOf(bmp, band + 3, H >> 1), [255, 255, 255]), "the page inside the frame is white")
  }
  // Every line whole: a text too wide for its box is drawn smaller, not cut
  // (settings/PanelPainter.h drawText) - so nothing of it reaches the box's
  // right edge. On the 4"'s 480 px the name and IP were cut mid-address
  // until 2026-11-28, and the version too.
  for (const line of page.items.filter((i) => i.kind === "text" || i.kind === "corner")) {
    let inked = 0
    for (let y = line.y; y < line.y + line.h; y++)
      for (let x = line.x + line.w - 3; x < line.x + line.w; x++) if (!near(pixelOf(bmp, x, y), [255, 255, 255], 60)) inked++
    result(inked === 0, `«${line.label}» whole, not cut at its box's edge${inked ? ` (${inked} px at the edge)` : ""}`)
  }

  // --- MQTT red when the broker cannot be reached, green when it can again
  const [host, port] = broker.split(":")
  if (!host || !port) throw new Error(`no broker to move away from: «${mqtt?.detail}»`)
  const configure = async (h, p) => {
    const res = await fetch(`${BASE}/api/mqtt?host=${encodeURIComponent(h)}&port=${p}`, { method: "POST", signal: AbortSignal.timeout(8000) })
    if (!res.ok) throw new Error(`/api/mqtt answered ${res.status}`)
    resetOverUsb()
    await sleep(3000)
    if (!(await waitReachable(90000))) throw new Error("the board did not come back after its broker was changed")
  }
  try {
    await configure(UNREACHABLE, 1883)
    page = await until((p) => item(p, "MQTT")?.detailTone === "alarm", 40000)
    const red = item(page, "MQTT")
    result(red?.detail === `${UNREACHABLE}:1883 - not reachable` && red.detailTone === "alarm", `a broker out of reach: red, «${red?.detail}»`)
  } finally {
    await configure(host, port)
  }
  page = await until((p) => item(p, "MQTT")?.detailTone === "good", 40000)
  const green = item(page, "MQTT")
  result(green?.detail === `${broker} - connected`, `the broker back: green, «${green?.detail}»`)

  console.log(failed ? "FAIL - the board's status screen" : "PASS - the board's status screen with no project")
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
