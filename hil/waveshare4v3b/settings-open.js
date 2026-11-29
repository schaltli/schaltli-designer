// The device settings opened from the project on the 4.3B (designer
// docs/2026-11-18-device-settings.md decisions 6 and 7;
// tasks/device-settings-todo.md F8):
//
//  1. The board's DDF declares the feature «device-settings».
//  2. A project with a button «Open device settings» (open-device-settings):
//     the button opens them; the five-second hold does nothing there.
//  3. The same button with the old id (goto-setup-mode) opens them too, not
//     the access point.
//  4. A project with no such button: the hold opens them.
//  The main page opened in 2. also carries the hardware line and the
//  count of starts from power, crashes and brownouts (#86).
//
//   node -r ./hil/device-auth.js hil/waveshare4v3b/settings-open.js --device 192.168.1.117 --port COM3
//
// The project is the smoke test's six screens (hil/waveshare/fixtures) made
// the board's own, its «SENDEN» button on screen 2 given the action; it is
// left installed without the button. Taps and the hold over USB
// (hil/usb-touch.js), the settings read over USB (`hil-ui`). Exit 2 when the
// board cannot be reached.

const fs = require("fs")
const path = require("path")
const JSZip = require("jszip")
const { tap, hold } = require("../usb-touch")
const { forPort, item, sleep, boardOf } = require("../device-settings-ui")
const { loadDdf } = require("../conformance/ddf")

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const DEVICE = opt("device", "192.168.1.117")
const PORT = opt("port", "COM3")
let DEVICE_ID = opt("device-id", null) // the board's own, from its DDF
const BASE = `http://${DEVICE}`
let EMPTY = null // outside the project, where the hold lies: boardOf()
let HOLD_MS = 6000 // how long it lasts: boardOf() (11 s on the PaperS3)
// «SENDEN» on screen 2: x 40, y 240, 280×46 - drawn at the panel's top left.
const BUTTON = [180, 263]

const { ui, until, tapItem } = forPort(PORT)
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

// The smoke test's screens as this board's project, «SENDEN» given `action`
// (none: as it is); the board restarts onto it.
async function install(action) {
  const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, "..", "waveshare", "fixtures", "smoke-test.zip")))
  const project = JSON.parse(await zip.file("project.json").async("string"))
  project.deviceId = DEVICE_ID
  if (action) project.screens[1].objects.find((o) => o.id === "obj-tap-button").properties.action = { type: action }
  zip.file("project.json", JSON.stringify(project))
  const form = new FormData()
  form.append("file", new Blob([await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" })]), "smoke.zip")
  const res = await fetch(`${BASE}/api/project`, { method: "POST", body: form, signal: AbortSignal.timeout(120000) })
  if (!res.ok) throw new Error(`the project was refused: ${res.status} ${(await res.text()).slice(0, 120)}`)
  await sleep(8000)
  const deadline = Date.now() + 120000
  for (;;) {
    try {
      const s = await (await fetch(`${BASE}/api/device-settings`, { signal: AbortSignal.timeout(5000) })).json()
      if (s.screens?.some((x) => x.id === "screen-6")) break
    } catch {}
    if (Date.now() > deadline) throw new Error("the board did not come back with the project")
    await sleep(3000)
  }
  await sleep(3000)
}

// Screen 2 on the glass, the display lit (a first contact on a dark one only wakes it).
async function onScreenTwo() {
  const r = await fetch(`${BASE}/api/screen?index=1`, { method: "POST", signal: AbortSignal.timeout(10000) })
  if (!r.ok) throw new Error(`/api/screen answered ${r.status}`)
  tap(PORT, ...EMPTY)
  await sleep(1000)
}

async function holdOnce() {
  tap(PORT, ...EMPTY)
  await sleep(800)
  hold(PORT, ...EMPTY, HOLD_MS + 500)
  await sleep(HOLD_MS + 2000)
  return ui()
}

async function closeSettings() {
  const page = await until((p) => p.page === "main", 6000)
  if (page?.page === "main") await tapItem(page, "Close", 1500)
}

async function main() {
  if (!(await reachable())) {
    console.warn(`SKIPPED - ${DEVICE} unreachable (switched on? node hil/test-interface.js on)`)
    process.exit(2)
  }
  const board = await boardOf(DEVICE)
  DEVICE_ID = DEVICE_ID ?? board.deviceId
  EMPTY = board.empty
  HOLD_MS = board.holdMs
  console.log(`  ${DEVICE_ID}, ${board.width}×${board.height}`)

  // --- 1. The DDF says so
  const ddf = await loadDdf(DEVICE)
  result(ddf.supportedFeatures.includes("device-settings"), `the DDF declares «device-settings»: ${ddf.supportedFeatures.join(", ")}`)

  // --- 2. The button opens them, the hold does not
  console.log("  2. a project with «Open device settings»")
  await install("open-device-settings")
  await onScreenTwo()
  result(ui()?.page === "none", "the project runs")
  tap(PORT, ...BUTTON)
  let page = await until((p) => p.page === "main", 8000)
  result(page?.page === "main", `the button opened the settings: «${page?.page}»`)
  result(!!item(page, "Close"), "with «Close» back to the project")
  // The hardware line (#86): chip and revision, flash and PSRAM, the touch
  // controller after them where the board can read it - for a photo from
  // the field, since nothing electronic names a board's revision.
  const hardware = (page?.items || []).find((i) => /^ESP32\S* v\d+\.\d+, \d+ MB flash, \d+ MB PSRAM/.test(i.label))
  result(!!hardware, `the main page says what the board is made of: «${hardware?.label}»`)
  // And how often it started from power, a crash, a brownout, counted in
  // NVS - with the last crash's address once there was one (#86).
  const restarts = (page?.items || []).find((i) => /^Starts: \d+ power-on, \d+ crash(es)?, \d+ brownouts?( - last crash 0x[0-9a-f]{8}, elf \w+)?$/.test(i.label))
  result(!!restarts, `the main page counts the board's starts: «${restarts?.label}»`)
  await closeSettings()
  result(ui()?.page === "none", "«Close»: the project again")
  page = await holdOnce()
  result(page?.page === "none", `a hold of ${(HOLD_MS + 500) / 1000} s does nothing in this project: «${page?.page}»`)

  // --- 3. The old id
  console.log("  3. the old id, goto-setup-mode")
  await install("goto-setup-mode")
  await onScreenTwo()
  tap(PORT, ...BUTTON)
  page = await until((p) => p.page === "main", 8000)
  result(page?.page === "main", `the old id opens the settings: «${page?.page}»`)
  result(await reachable(), "and no access point: the board stays on its network")
  await closeSettings()

  // --- 4. No button: the hold opens them
  console.log("  4. a project with no such button")
  await install(null)
  page = await holdOnce()
  result(page?.page === "main", `the hold opens the settings: «${page?.page}»`)
  await closeSettings()

  console.log(failed ? "FAIL - the board's settings opened from the project" : "PASS - the board's settings: the button opens them, the hold only where there is none")
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
