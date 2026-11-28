// The MQTT page on the 4.3B (designer docs/2026-11-18-device-settings.md
// decisions 2 and 3; tasks/device-settings-todo.md F6):
//
//  1. A broker out of reach is not taken: «Could not connect to …» in red,
//     the old broker kept and still connected, no restart.
//  2. A board with no broker at all says «Not set up» in red - and gets one
//     through the page alone: «Host» typed on the screen's keyboard, «Save»,
//     connected without a restart.
//
//   node -r ./hil/device-auth.js hil/waveshare4v3b/settings-mqtt.js --device 192.168.1.117 --port COM3
//
// Taps over USB (hil/usb-touch.js), the page read over USB (`hil-ui`). The
// broker is the one the board has when the run starts. A board with a project
// has it erased first: the status screen is where the settings open by
// themselves. Exit 2 when the board cannot be reached.

const path = require("path")
const { execFileSync } = require("child_process")
const { send } = require("../usb-touch")
const { forPort, item, sleep } = require("../device-settings-ui")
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

const { ui, until, tapItem, wake, type, clearLine } = forPort(PORT)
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

// The board's uptime over USB: a restart in between would show.
function uptimeMs() {
  const m = /uptime (\d+) ms/.exec(send(PORT, "hil-diag", 4000))
  return m ? Number(m[1]) : -1
}

// From the main page: MQTT, «Host» typed anew, OK, «Save».
async function setHost(host) {
  let page = await until((p) => p.page === "main", 10000)
  await wake()
  await tapItem(page, "MQTT")
  page = await until((p) => p.page === "mqtt", 10000)
  await tapItem(page, "Host")
  page = ui()
  if (page?.page !== "mqtt-field") throw new Error(`«Host» did not open the keyboard: ${page?.page}`)
  await clearLine()
  await type(host)
  await tapItem(ui(), "OK", 900)
  page = ui()
  result(item(page, "Host")?.detail === host, `«Host» shows what was typed: «${item(page, "Host")?.detail}»`)
  await tapItem(page, "Save", 1500)
}

async function main() {
  if (!(await reachable())) {
    console.warn(`SKIPPED - ${DEVICE} unreachable (switched on? node hil/test-interface.js on)`)
    process.exit(2)
  }
  let page = ui()
  if (page?.page !== "main") {
    console.log(`  the settings are not open (${page?.page}): erasing the project over USB (${PORT})`)
    eraseProjectOverUsb(PORT)
    if (!(await waitReachable(120000))) throw new Error("the board did not come back after its project was erased")
    await sleep(2000)
  }
  page = await until((p) => p.page === "main" && item(p, "MQTT")?.detailTone === "good", 30000)
  const before = item(page, "MQTT")?.detail ?? ""
  const broker = before.replace(/ - connected$/, "")
  const [host, port] = broker.split(":")
  if (!host || !port) throw new Error(`no broker connected to start from: «${before}»`)

  // --- 1. A broker out of reach is not taken
  console.log("  1. a broker out of reach")
  const t0 = uptimeMs()
  await setHost(UNREACHABLE)
  page = await until((p) => p.items.some((i) => i.label.startsWith("Could not connect")), 30000)
  const message = page?.items.find((i) => i.label.startsWith("Could not connect"))
  result(message?.label === `Could not connect to ${UNREACHABLE}:${port}` && message.tone === "alarm", `«${message?.label}» in red`)
  await tapItem(page, "Back")
  page = await until((p) => p.page === "main" && item(p, "MQTT")?.detailTone === "good", 30000)
  result(item(page, "MQTT")?.detail === before, `the old broker kept and connected: «${item(page, "MQTT")?.detail}»`)
  result(uptimeMs() > t0, "no restart")

  // --- 2. No broker at all, then one through the page alone
  console.log("  2. no broker at all")
  const cleared = await fetch(`${BASE}/api/mqtt?host=&port=1883`, { method: "POST", signal: AbortSignal.timeout(8000) })
  if (!cleared.ok) throw new Error(`/api/mqtt answered ${cleared.status}`)
  execFileSync(process.execPath, [path.join(__dirname, "..", "test-interface.js"), "reset", "--port", PORT], { stdio: "ignore" })
  await sleep(4000)
  page = await until((p) => p.page === "main" && item(p, "MQTT")?.detail === "Not set up", 60000)
  result(item(page, "MQTT")?.detailTone === "alarm", `the status screen: MQTT «${item(page, "MQTT")?.detail}» in red`)
  await waitReachable(60000)
  const t1 = uptimeMs()
  await setHost(host)
  page = await until((p) => p.page === "main" && item(p, "MQTT")?.detailTone === "good", 30000)
  result(item(page, "MQTT")?.detail === `${host}:${port} - connected`, `through the page alone: «${item(page, "MQTT")?.detail}»`)
  result(uptimeMs() > t1, "connected without a restart")

  console.log(failed ? "FAIL - the board's MQTT page" : "PASS - the board's MQTT page: a broker out of reach not taken, one set through the page")
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
