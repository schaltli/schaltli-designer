// The WiFi page on the 4.3B (designer docs/2026-11-18-device-settings.md
// decisions 1, 2, 3 and 5; tasks/device-settings-todo.md F5):
//
//  1. A wrong password keeps the old network: «Could not connect to …», the
//     board still on its network, no restart.
//  2. A board with no WiFi at all (its credentials forgotten) opens no access
//     point: the status screen says «Not set up» in red - and it gets back on
//     its network through the settings alone: the list, the network, its
//     password typed on the screen's keyboard, OK.
//
//   node -r ./hil/device-auth.js hil/waveshare4v3b/settings-wifi.js --device 192.168.1.117 --port COM3
//
// Everything on the board by taps over USB (hil/usb-touch.js), read over USB
// (`hil-ui`): step 2 has no network to read through. The network and its
// password are this bench's (SCHALTLI_HOME_WIFI_SSID / _PASSWORD in
// .env.local, as hil/boards-network.js reads them). A board with a project
// has it erased first: the status screen is where the settings open by
// themselves. Exit 2 when the board cannot be reached or no password is set.

const fs = require("fs")
const path = require("path")
const { execFileSync } = require("child_process")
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

function envLocal() {
  const env = {}
  const file = path.join(__dirname, "..", "..", ".env.local")
  if (!fs.existsSync(file)) return env
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2")
  }
  return env
}
const ENV = envLocal()
const SSID = process.env.SCHALTLI_HOME_WIFI_SSID ?? ENV.SCHALTLI_HOME_WIFI_SSID ?? "datentrampolin"
const PASSWORD = process.env.SCHALTLI_HOME_WIFI_PASSWORD ?? ENV.SCHALTLI_HOME_WIFI_PASSWORD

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

const { ui, until, tapItem, type } = forPort(PORT)

// From the main page: WiFi, the scan, the network, its password, OK.
async function joinThroughThePage(password) {
  let page = await until((p) => p.page === "main", 10000)
  await tapItem(page, "Schaltli is running") // wakes a dark display; does nothing else
  await tapItem(page, "WiFi")
  page = await until((p) => p.page === "wifi" && p.items.some((i) => i.kind === "network"), 30000)
  // A scan can miss a network a weak board hears only now and then (the
  // knob at -74 dBm, 2026-11-28 - and was then left with no WiFi): «Scan»
  // again, three times, before giving up.
  for (let again = 0; again < 3 && !page?.items.some((i) => i.kind === "network" && i.label === SSID); again++) {
    console.log(`  «${SSID}» not in the list yet: «Scan» again`)
    await tapItem(page, "Scan", 1500)
    page = await until((p) => p.page === "wifi" && p.items.some((i) => i.kind === "network" && i.label === SSID), 20000)
  }
  const row = page?.items.find((i) => i.kind === "network" && i.label === SSID)
  if (!row) throw new Error(`«${SSID}» is not in the list: ${page?.items.filter((i) => i.kind === "network").map((i) => i.label).join(", ")}`)
  await tapItem(page, SSID, 0)
  await sleep(1000)
  page = ui()
  if (page?.page !== "wifi-password") throw new Error(`picking «${SSID}» did not open its password: ${page?.page}`)
  result(!!item(page, `Password for ${SSID}`), `its password asked on the keyboard: «Password for ${SSID}»`)
  await type(password)
  page = ui()
  result(!!item(page, password), "the line shows what was typed")
  await tapItem(page, "OK", 1500)
}

async function main() {
  if (!PASSWORD) {
    console.warn("SKIPPED - no SCHALTLI_HOME_WIFI_PASSWORD in .env.local")
    process.exit(2)
  }
  let page
  if (!(await reachable())) {
    // A board left with no WiFi (an earlier run stopped halfway): back on its
    // network through the page, as step 2 does, before anything else.
    page = ui()
    if (page?.page === "main" && item(page, "WiFi")?.detail === "Not set up") {
      console.log("  the board has no WiFi: joining it through the page first")
      await joinThroughThePage(PASSWORD)
      if (!(await waitReachable(60000))) throw new Error("the board did not come back on its network through the page")
    } else {
      console.warn(`SKIPPED - ${DEVICE} unreachable (switched on? node hil/test-interface.js on)`)
      process.exit(2)
    }
  }
  page = ui()
  if (page?.page !== "main") {
    console.log(`  the settings are not open (${page?.page}): erasing the project over USB (${PORT})`)
    eraseProjectOverUsb(PORT)
    if (!(await waitReachable(120000))) throw new Error("the board did not come back after its project was erased")
    await sleep(2000)
  }

  // --- 1. A wrong password keeps the old network
  console.log("  1. a wrong password")
  await joinThroughThePage("not-the-password-1")
  page = await until((p) => p.items.some((i) => i.label.startsWith("Could not connect")), 40000)
  const message = page?.items.find((i) => i.label.startsWith("Could not connect"))
  result(message?.label === `Could not connect to ${SSID}` && message.tone === "alarm", `«${message?.label}» in red`)
  result(await waitReachable(40000), `the board back on its network at ${DEVICE}, no restart needed`)
  await tapItem(ui(), "Back")
  page = await until((p) => p.page === "main" && item(p, "WiFi")?.detailTone === "good", 20000)
  result(item(page, "WiFi")?.detail === `${SSID} - ${DEVICE}`, `the main page: WiFi green again, «${item(page, "WiFi")?.detail}»`)

  // --- 2. No WiFi at all: no access point, back through the page alone
  console.log("  2. no WiFi at all")
  await fetch(`${BASE}/api/forget-wifi`, { method: "POST", signal: AbortSignal.timeout(8000) }).catch(() => {})
  await sleep(8000)
  page = await until((p) => p.page === "main" && item(p, "WiFi")?.detail === "Not set up", 30000)
  result(item(page, "WiFi")?.detailTone === "alarm", `the status screen: WiFi «${item(page, "WiFi")?.detail}» in red`)
  result(!(await reachable()), "no network: the board is not reachable")
  // No access point in the air (where this PC has WiFi to look with).
  try {
    const seen = execFileSync("netsh", ["wlan", "show", "networks"], { encoding: "utf8", timeout: 15000 })
    result(!/-setup\s*$/m.test(seen), "no «…-setup» access point in the air")
  } catch {
    console.log("  (this PC has no WiFi to look for an access point with - skipped)")
  }
  await joinThroughThePage(PASSWORD)
  page = await until((p) => p.page === "main" && item(p, "WiFi")?.detailTone === "good", 40000)
  result(item(page, "WiFi")?.detail === `${SSID} - ${DEVICE}`, `through the page alone: WiFi green, «${item(page, "WiFi")?.detail}»`)
  result(await waitReachable(30000), `the board reachable again at ${DEVICE}`)
  page = await until((p) => item(p, "MQTT")?.detailTone === "good", 30000)
  result(/ - connected$/.test(item(page, "MQTT")?.detail ?? ""), `MQTT connected again: «${item(page, "MQTT")?.detail}»`)

  console.log(failed ? "FAIL - the board's WiFi page" : "PASS - the board's WiFi page: a wrong password kept the old network, a board with none got back through the page")
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
