// The Display page, «Restart» and «Close» on the 4.3B (designer
// docs/2026-11-18-device-settings.md decision 2 and its edge cases;
// tasks/device-settings-todo.md F7):
//
//  1. The setup hold over a project opens the settings, on their main page.
//  2. Each Display choice is saved at the tap and in effect at once:
//     «Idle after», «Then» and «On wake» (the project's screens; designer
//     docs/2026-12-06-night-screen.md), «Keyboard»
//     (the next keyboard has the layout's keys).
//     On the RGB boards (#86) also «Wake mode» - Normal, Panel restart, Keep
//     backlight, System restart, saved at the tap - and «Test wake-up»: dark
//     for three seconds in that mode (the panel muted under «Keep backlight»),
//     back on the Display page; under «System restart» the board restarts
//     instead and opens its settings again, the mode still set. A touch in
//     the dark ends the test early and does nothing else. Elsewhere neither
//     is offered.
//     On the 4.3B (#94) also «Pixel clock»: 12 MHz (recommended), 14, 16 and
//     round, saved at the tap (the board's own stored as 0) and switched
//     live; 16 is left set for 3., whose restart must come up at 16, and
//     then put back to the board's own over HTTP, live again. A board that
//     says «not offered» in /api/debug has no such row.
//  3. A project deployed while they are open: they are open again after the
//     restart, and «Close» shows the new project.
//  4. The display going dark closes them, without saving.
//  5. «Restart» restarts onto the project.
//
//   node -r ./hil/device-auth.js hil/waveshare4v3b/settings-display.js --device 192.168.1.117 --port COM3
//
// Taps over USB (hil/usb-touch.js), the page read over USB (`hil-ui`). The
// project is the smoke test's six screens (hil/waveshare/fixtures), made the
// board's own; it stays installed. The Display settings the board had are
// put back at the end. Exit 2 when the board cannot be reached.

const fs = require("fs")
const path = require("path")
const JSZip = require("jszip")
const { send, tap, hold } = require("../usb-touch")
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
// E-paper never goes dark: the darkness that closes the settings does not
// come, and «Then: Display off» leaves the picture.
let PAPER = false
// A light that dims: «Idle brightness» beside a night screen.
let DIMS = false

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
async function waitReachable(ms) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (await reachable()) return true
    await sleep(2000)
  }
  return false
}
async function settings() {
  return (await fetch(`${BASE}/api/device-settings`, { signal: AbortSignal.timeout(8000) })).json()
}
async function debugText() {
  return (await fetch(`${BASE}/api/debug`, { signal: AbortSignal.timeout(8000) })).text()
}
// Whether the board's own timer and idle screen are these: the rgbpanel
// boards' /api/debug says it in a line, the knob's in its JSON.
async function inEffect(seconds, idleScreenId) {
  const text = await debugText()
  return (
    text.includes(`${seconds} s, idle screen "${idleScreenId}"`) ||
    (text.includes(`"displayOffAfterSeconds":${seconds},`) && text.includes(`"idleScreenId":"${idleScreenId}"`))
  )
}
function uptimeMs() {
  const m = /uptime (\d+) ms/.exec(send(PORT, "hil-diag", 4000))
  return m ? Number(m[1]) : -1
}

// The smoke test's screens as this board's project; the board restarts onto it.
async function install() {
  const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, "..", "waveshare", "fixtures", "smoke-test.zip")))
  const project = JSON.parse(await zip.file("project.json").async("string"))
  project.deviceId = DEVICE_ID
  zip.file("project.json", JSON.stringify(project))
  const form = new FormData()
  form.append("file", new Blob([await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" })]), "smoke.zip")
  const res = await fetch(`${BASE}/api/project`, { method: "POST", body: form, signal: AbortSignal.timeout(120000) })
  if (!res.ok) throw new Error(`the project was refused: ${res.status} ${(await res.text()).slice(0, 120)}`)
  await sleep(8000)
  const deadline = Date.now() + 120000
  for (;;) {
    try {
      const s = await settings()
      if (s.screens?.some((x) => x.id === "screen-6")) break
    } catch {}
    if (Date.now() > deadline) throw new Error("the board did not come back with the project")
    await sleep(3000)
  }
  await sleep(3000)
  return project.screens
}

// The hold, on a lit display: a first contact on a dark one only wakes it.
async function openByHold() {
  tap(PORT, ...EMPTY)
  await sleep(800)
  const held = Date.now()
  hold(PORT, ...EMPTY, HOLD_MS)
  const page = await until((p) => p.page === "main", HOLD_MS + 6000)
  // Until the finger is up: a tap while it is still held continues its
  // contact, and the settings swallow that one (the PaperS3's 11 s hold
  // opens them at 10, 2026-11-28).
  const left = HOLD_MS + 600 - (Date.now() - held)
  if (left > 0) await sleep(left)
  return page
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
  PAPER = board.paper
  DIMS = board.dims
  console.log(`  ${DEVICE_ID}, ${board.width}×${board.height}`)
  const before = await settings()
  try {
    await run()
  } finally {
    // The board's own Display settings back, whatever happened.
    const body = new URLSearchParams({
      displayOffAfterSeconds: String(before.displayOffAfterSeconds),
      idleScreenId: before.idleScreenId ?? "",
      nightScreenId: before.nightScreenId ?? "",
      ...(before.wakeMode !== undefined ? { wakeMode: String(before.wakeMode) } : {}),
      ...(before.pixelClockMHz !== undefined ? { pixelClockMHz: String(before.pixelClockMHz) } : {}),
      ...(before.keyboardLayout ? { keyboardLayout: before.keyboardLayout } : {}),
    })
    await fetch(`${BASE}/api/device-settings`, { method: "POST", body, signal: AbortSignal.timeout(8000) }).catch(() => {})
  }
  console.log(failed ? "FAIL - the board's Display page, Restart and Close" : "PASS - the board's Display page, Restart and Close")
  process.exit(failed ? 1 : 0)
}

// «Wake mode» and «Test wake-up» (#86), on the Display page; leaves it on it.
async function wakeModes(page) {
  const wakeLine = async () => (/wake mode [^\n]*/.exec(await debugText()) || [""])[0]
  result(item(page, "Wake mode")?.detail === "Normal", `«Wake mode» shows what is set: «${item(page, "Wake mode")?.detail}»`)
  // One test of the mode chosen: dark, then the Display page again.
  const tryWake = async (mode, darkSign) => {
    await tapItem(page, "Test wake-up", 600)
    const dark = await wakeLine()
    result(dark.includes("wake test dark") && (!darkSign || dark.includes(darkSign)), `«Test wake-up» under ${mode}: dark - «${dark}»`)
    await sleep(4500)
    const lit = await wakeLine()
    page = ui()
    result(!lit.includes("wake test dark") && !lit.includes("panel muted") && page?.page === "display",
      `and lit again on the Display page - «${lit}», page «${page?.page}»`)
  }
  // «System restart»: the board starts anew, its settings open again (they
  // were open by hand over a project), the mode still set.
  const tryRestart = async () => {
    const t0 = uptimeMs()
    await tapItem(page, "Test wake-up", 600)
    await sleep(6000)
    result(await waitReachable(90000), "«Test wake-up» under System restart: back on the network")
    const up = uptimeMs()
    result(up >= 0 && (t0 < 0 || up < t0), `the board restarted: uptime ${up} ms, before ${t0} ms`)
    page = await until((p) => p.page === "main", 20000)
    const line = await wakeLine()
    result(page?.page === "main" && line.startsWith("wake mode System restart"), `its settings open again, the mode kept: «${page?.page}», «${line}»`)
    await tapItem(page, "Display")
    page = await until((p) => p.page === "display", 6000)
  }
  await tryWake("Normal")
  const expect = [["Panel restart", 1, ""], ["Keep backlight", 2, "panel muted"], ["System restart", 3, ""], ["Normal", 0, ""]]
  for (const [label, value, darkSign] of expect) {
    await tapItem(page, "Wake mode")
    page = ui()
    const s = await settings()
    result(item(page, "Wake mode")?.detail === label && s.wakeMode === value && (await wakeLine()).startsWith(`wake mode ${label}`),
      `a tap: «${item(page, "Wake mode")?.detail}», saved ${s.wakeMode}, in effect`)
    if (value === 3) await tryRestart()
    else if (value !== 0) await tryWake(label, darkSign)
  }
  // A touch in the test's darkness wakes and does nothing else.
  const keyboard = item(page, "Keyboard")?.detail
  await tapItem(page, "Test wake-up", 600)
  await tapItem(page, "Keyboard", 900)
  const after = await wakeLine()
  page = ui()
  result(!after.includes("wake test dark") && item(page, "Keyboard")?.detail === keyboard,
    `a touch in the dark ended the test, «Keyboard» untouched: «${item(page, "Keyboard")?.detail}» - «${after}»`)
  return page
}

// «Pixel clock» (#94), on the Display page; leaves it on it, at 16 MHz.
const clockLine = async () => (/pixel clock [^\n]*/.exec(await debugText()) || [""])[0]
async function pixelClocks(page) {
  result(item(page, "Pixel clock")?.detail === "12 MHz (recommended)" && (await settings()).pixelClockMHz === 0,
    `«Pixel clock» shows the board's own: «${item(page, "Pixel clock")?.detail}»`)
  for (const [label, stored, mhz] of [["14 MHz", 14, "14.0"], ["16 MHz", 16, "16.0"], ["12 MHz (recommended)", 0, "12.0"], ["14 MHz", 14, "14.0"], ["16 MHz", 16, "16.0"]]) {
    await tapItem(page, "Pixel clock")
    page = ui()
    const s = await settings()
    const line = await clockLine()
    result(item(page, "Pixel clock")?.detail === label && s.pixelClockMHz === stored && line.startsWith(`pixel clock ${mhz} MHz`),
      `a tap: «${item(page, "Pixel clock")?.detail}», saved ${s.pixelClockMHz}, in effect - «${line}»`)
  }
  return page
}

async function run() {
  console.log("  installing the smoke test's six screens")
  const screens = await install()
  // Long enough not to go dark while this runs.
  await fetch(`${BASE}/api/device-settings`, { method: "POST", body: new URLSearchParams({ displayOffAfterSeconds: "300", idleScreenId: "", nightScreenId: "" }), signal: AbortSignal.timeout(8000) })
  // The RGB boards say their wake mode in /api/debug and offer it (#86).
  const offersWake = /\n\s*wake mode /.test(await debugText())
  if (offersWake) await fetch(`${BASE}/api/device-settings`, { method: "POST", body: new URLSearchParams({ wakeMode: "0" }), signal: AbortSignal.timeout(8000) })
  // The 4.3B offers «Pixel clock» and says so in /api/debug (#94).
  const offersClock = (await clockLine()).includes(", offered")
  if (offersClock) await fetch(`${BASE}/api/device-settings`, { method: "POST", body: new URLSearchParams({ pixelClockMHz: "0" }), signal: AbortSignal.timeout(8000) })
  // Settings an earlier run left open stay open over the install (F7):
  // closed first, so this run starts on the project.
  let left = ui()
  if (left?.page === "main" && item(left, "Close")) {
    console.log("  (settings left open by an earlier run: closed)")
    await tapItem(left, "Close", 1500)
    left = await until((p) => p.page === "none", 8000)
  }
  result(left?.page === "none", "the project runs, no settings open")

  // --- 1. The hold opens them
  console.log("  1. the setup hold")
  let page = await openByHold()
  result(page?.page === "main", `the hold opened the settings: «${page?.page}»`)
  result(!!item(page, "Close"), "«Close» is there: a project to go back to")

  // --- 2. The Display page
  console.log("  2. the Display page")
  await tapItem(page, "Display")
  page = await until((p) => p.page === "display", 8000)
  result(page?.page === "display", "«Display» opened its page")
  result(!item(page, "Display off after") && !item(page, "Start screen"), "the old rows are gone")
  result(item(page, "Idle after")?.detail === "5 min", `«Idle after» shows what is set: «${item(page, "Idle after")?.detail}»`)
  await tapItem(page, "Idle after")
  page = ui()
  let s = await settings()
  result(item(page, "Idle after")?.detail === "15 min" && s.displayOffAfterSeconds === 900, `a tap: «${item(page, "Idle after")?.detail}», saved ${s.displayOffAfterSeconds} s`)
  if (!PAPER) result(await inEffect(900, ""), "in effect at once (the board's own timer)")

  result(item(page, "Then")?.detail === "Display off", `«Then» Display off yet: «${item(page, "Then")?.detail}»`)
  await tapItem(page, "Then")
  page = ui()
  s = await settings()
  result(item(page, "Then")?.detail === screens[0].name && s.nightScreenId === screens[0].id, `a tap: the first screen, «${item(page, "Then")?.detail}», saved «${s.nightScreenId}»`)
  result(!!item(page, "Idle brightness") === (DIMS && !PAPER), `«Idle brightness» ${DIMS && !PAPER ? "offered" : "not offered"} with a night screen`)
  // Round to Display off again, as it was.
  for (let i = 0; i < screens.length + 1 && item(page, "Then")?.detail !== "Display off"; i++) {
    await tapItem(page, "Then")
    page = ui()
  }
  result((await settings()).nightScreenId === "", "«Then» back to Display off")

  result(item(page, "On wake")?.detail === "Last screen", `«On wake» Last screen yet: «${item(page, "On wake")?.detail}»`)
  await tapItem(page, "On wake")
  page = ui()
  s = await settings()
  result(item(page, "On wake")?.detail === screens[0].name && s.idleScreenId === screens[0].id, `a tap: the first screen, «${item(page, "On wake")?.detail}», saved «${s.idleScreenId}»`)
  await tapItem(page, "On wake")
  page = ui()
  s = await settings()
  result(item(page, "On wake")?.detail === screens[1].name && s.idleScreenId === screens[1].id, `another: the next screen, «${item(page, "On wake")?.detail}»`)
  if (!PAPER) result(await inEffect(900, screens[1].id), "in effect at once")

  // Round to de-CH; its keyboard has «ü».
  for (let i = 0; i < 3 && item(page, "Keyboard")?.detail !== "de-CH"; i++) {
    await tapItem(page, "Keyboard")
    page = ui()
  }
  s = await settings()
  result(item(page, "Keyboard")?.detail === "de-CH" && s.keyboardLayout === "de-CH", `«Keyboard» de-CH, saved «${s.keyboardLayout}»`)

  if (!offersWake) {
    result(!item(page, "Wake mode") && !item(page, "Test wake-up"), "no «Wake mode», no «Test wake-up»: not an RGB board")
  } else {
    page = await wakeModes(page)
  }
  if (offersClock) page = await pixelClocks(page)
  else result(!item(page, "Pixel clock"), "no «Pixel clock»: not offered on this board")
  await tapItem(page, "Back")
  page = await until((p) => p.page === "main", 6000)
  await tapItem(page, "MQTT")
  page = await until((p) => p.page === "mqtt", 6000)
  await tapItem(page, "Host")
  page = ui()
  result(page?.items.some((i) => i.kind === "key" && i.label === "ü"), "the next keyboard has the Swiss keys («ü»)")
  await tapItem(page, "Cancel")
  page = await until((p) => p.page === "mqtt", 6000)
  await tapItem(page, "Back")
  page = await until((p) => p.page === "main", 6000)

  // --- 3. A deploy while they are open
  console.log("  3. a project deployed while they are open")
  const t0 = uptimeMs()
  await install()
  result(uptimeMs() < t0 || t0 < 0, "the board restarted onto the new project")
  page = await until((p) => p.page === "main", 20000)
  result(page?.page === "main", `the settings are open again after the restart: «${page?.page}»`)
  if (offersClock) {
    result((await clockLine()).startsWith("pixel clock 16.0 MHz"), `the restart came up at the clock chosen: «${await clockLine()}»`)
    const res = await fetch(`${BASE}/api/device-settings`, { method: "POST", body: new URLSearchParams({ pixelClockMHz: "0" }), signal: AbortSignal.timeout(8000) })
    result(res.ok && (await settings()).pixelClockMHz === 0 && (await clockLine()).startsWith("pixel clock 12.0 MHz"),
      `over HTTP back to the board's own, live: «${await clockLine()}»`)
    const bad = await fetch(`${BASE}/api/device-settings`, { method: "POST", body: new URLSearchParams({ pixelClockMHz: "13" }), signal: AbortSignal.timeout(8000) })
    result(!(await bad.json()).success && (await settings()).pixelClockMHz === 0, "13 MHz refused, nothing changed")
  }
  await tapItem(page, "Close", 1500)
  page = ui()
  result(page?.page === "none", `«Close» shows the project: «${page?.page}»`)

  // --- 4. Dark closes them
  if (!PAPER) {
  console.log("  4. the display going dark")
  await fetch(`${BASE}/api/device-settings`, { method: "POST", body: new URLSearchParams({ displayOffAfterSeconds: "15" }), signal: AbortSignal.timeout(8000) })
  page = await openByHold()
  await tapItem(page, "MQTT")
  page = await until((p) => p.page === "mqtt", 6000)
  result(page?.page === "mqtt", "open, on the MQTT page")
  page = await until((p) => p.page === "none", 30000, 2000)
  result(page?.page === "none", `dark after 15 s: closed, «${page?.page}»`)
  await fetch(`${BASE}/api/device-settings`, { method: "POST", body: new URLSearchParams({ displayOffAfterSeconds: "300" }), signal: AbortSignal.timeout(8000) })
  }

  // --- 5. Restart
  console.log("  5. «Restart»")
  page = await openByHold()
  await tapItem(page, "Restart", 500)
  await sleep(8000)
  result(await waitReachable(90000), "back on the network")
  const up = uptimeMs()
  result(up > 0 && up < 120000, `restarted: uptime ${up} ms`)
  page = await until((p) => p.page === "none", 10000)
  result(page?.page === "none", `onto the project, the settings closed: «${page?.page}»`)
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
