// The «Settings PIN» on the 4.3B (designer docs/2026-11-18-device-settings.md
// decision 8, contract 2.16; tasks/device-settings-todo.md F9):
//
//  1. A project with a PIN: the hold opens the PIN pad, not the settings;
//     «Back» goes back to the project.
//  2. Three wrong PINs lock the pad for a minute - closing and opening again
//     does not unlock it; while locked a key does nothing.
//  3. After the minute the right PIN opens the settings; closed and opened
//     again, it is asked again.
//  4. A project without a PIN deployed over it: no PIN any more.
//
//   node -r ./hil/device-auth.js hil/waveshare4v3b/settings-pin.js --device 192.168.1.117 --port COM3
//
// The project is the smoke test's six screens (hil/waveshare/fixtures) made
// the board's own, with settingsPin as the designer exports it; it is left
// installed without one. Taps over USB (hil/usb-touch.js), the pages read over
// USB (`hil-ui`). Takes about two minutes, one of them the lock. Exit 2 when
// the board cannot be reached.

const fs = require("fs")
const path = require("path")
const JSZip = require("jszip")
const { tap, hold } = require("../usb-touch")
const { forPort, item, sleep, boardOf } = require("../device-settings-ui")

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
const PIN = "4711"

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

// The smoke test's screens as this board's project, with `pin` or none.
async function install(pin) {
  const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, "..", "waveshare", "fixtures", "smoke-test.zip")))
  const project = JSON.parse(await zip.file("project.json").async("string"))
  project.deviceId = DEVICE_ID
  if (pin) project.settingsPin = pin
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

// The hold on a lit display; the page it opened, or «none».
async function holdOpen() {
  tap(PORT, ...EMPTY)
  await sleep(800)
  const held = Date.now()
  hold(PORT, ...EMPTY, HOLD_MS)
  const page = await until((p) => p.page !== "none", HOLD_MS + 6000)
  // Until the finger is up: a tap while it is still held continues its
  // contact, and the settings swallow that one (the PaperS3's 11 s hold
  // opens them at 10, 2026-11-28).
  const left = HOLD_MS + 600 - (Date.now() - held)
  if (left > 0) await sleep(left)
  return page
}

const lineOf = (page) => page?.items.find((i) => i.kind === "text")

async function enter(digits) {
  for (const d of digits) await tapItem(ui(), d, 400)
  await tapItem(ui(), "OK", 900)
  return ui()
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
  // The display lit through the minute's wait - going dark closes the
  // settings (F7) - and the board's own value back at the end.
  const before = await (await fetch(`${BASE}/api/device-settings`, { signal: AbortSignal.timeout(8000) })).json()
  const displayOff = (seconds) =>
    fetch(`${BASE}/api/device-settings`, { method: "POST", body: new URLSearchParams({ displayOffAfterSeconds: String(seconds) }), signal: AbortSignal.timeout(8000) }).catch(() => {})
  try {
    await run(displayOff)
  } finally {
    await displayOff(before.displayOffAfterSeconds)
  }
  console.log(failed ? "FAIL - the board's settings PIN" : "PASS - the board's settings PIN: asked, locked after three, given, gone with a project without one")
  process.exit(failed ? 1 : 0)
}

async function run(displayOff) {
  // --- 1. The pad first; Back to the project
  console.log("  1. a project with a PIN")
  await install(PIN)
  await displayOff(300)
  let page = await holdOpen()
  result(page?.page === "pin", `the hold opens the PIN pad: «${page?.page}»`)
  result(lineOf(page)?.label === "Enter the PIN", `«${lineOf(page)?.label}»`)
  await tapItem(page, "Back", 1500)
  result(ui()?.page === "none", "«Back»: the project, no settings")

  // --- 2. Three wrong lock it
  console.log("  2. three wrong PINs")
  page = await holdOpen()
  page = await enter("0000")
  result(lineOf(page)?.label === "Wrong PIN" && lineOf(page)?.tone === "alarm", `one wrong: «${lineOf(page)?.label}» in red`)
  await enter("1234")
  page = await enter("9999")
  result(/^Locked - try again in \d+ s$/.test(lineOf(page)?.label ?? ""), `three wrong: «${lineOf(page)?.label}»`)
  const lockedAt = Date.now()
  await tapItem(page, "4", 600)
  page = ui()
  result(/^Locked/.test(lineOf(page)?.label ?? ""), "a key while locked does nothing")
  await tapItem(page, "Back", 1500)
  page = await holdOpen()
  result(page?.page === "pin" && /^Locked/.test(lineOf(page)?.label ?? ""), `closed and opened again: still «${lineOf(page)?.label}»`)

  // --- 3. After the minute, the right one; asked again next time
  console.log("  3. after the minute")
  page = await until((p) => lineOf(p)?.label === "Enter the PIN", 75000, 3000)
  const waited = Math.round((Date.now() - lockedAt) / 1000)
  result(lineOf(page)?.label === "Enter the PIN" && waited >= 55, `unlocked after about a minute (${waited} s)`)
  page = await enter(PIN)
  result(page?.page === "main", `the right PIN opens the settings: «${page?.page}»`)
  await tapItem(page, "Close", 1500)
  page = await holdOpen()
  result(page?.page === "pin", `closed and opened again: the PIN asked again, «${page?.page}»`)
  await tapItem(page, "Back", 1500)

  // --- 4. A project without a PIN over it
  console.log("  4. a project without a PIN deployed over it")
  await install(null)
  page = await holdOpen()
  result(page?.page === "main", `no PIN any more: the hold opens the settings, «${page?.page}»`)
  if (page?.page === "main") await tapItem(page, "Close", 1500)
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
