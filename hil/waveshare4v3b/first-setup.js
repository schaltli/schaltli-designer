#!/usr/bin/env node
// A first setup with no phone and no access point (designer
// docs/2026-11-18-device-settings.md decisions 1 and 5; issue #81;
// tasks/device-settings-todo.md checkpoint 3):
//
//  1. The whole chip erased and the factory image written
//     (hil/factory-flash/run.js) - no WiFi, no broker, no project, the test
//     interface off: a board as it comes from the factory.
//  2. It starts on the status screen: WiFi and MQTT «Not set up» in red, no
//     «…-setup» access point in the air.
//  3. WiFi through the settings alone: the list, the network, its password
//     on the screen's keyboard. WiFi green.
//  4. The broker through the settings alone: «Host» typed. MQTT green.
//  5. A project deployed as the designer deploys it, over MQTT
//     (hil/deploy-check.js): the board runs it, the settings closed. For
//     that one check the test interface goes on over USB, as on any bench
//     board - the user's way needs none.
//
//   SCHALTLI_FACTORY_FLASH=1 node -r ./hil/device-auth.js hil/waveshare4v3b/first-setup.js --device 192.168.1.117 --port COM3 [--broker 192.168.1.50:1883]
//
// The knob and the T-Encoder Pro (tasks/device-settings-todo.md K2): their
// device id, and the ring for every tap and every key typed - confirmed by a
// tap beside the items on the knob, which has no key, by the key on the
// T-Encoder Pro (hil/device-settings-ui.js):
//
//   ... first-setup.js --device 192.168.1.114 --port COM4 --device-id waveshare-knob-1v8 --ring tap
//   ... first-setup.js --device 192.168.1.58 --port COM9 --device-id lilygo-t-encoder-pro --ring key
//
// The PaperS3 by taps (P2):
//
//   ... first-setup.js --device 192.168.1.118 --port COM5 --device-id m5stack-papers3
//
// Armed by SCHALTLI_FACTORY_FLASH like factory-flash/run.js, and for the
// same reason: it throws away the board's credentials and settings. Without
// it, exit 2. The broker is the one the board has before (read over USB),
// or --broker. The network and its password are this bench's
// (SCHALTLI_HOME_WIFI_SSID / _PASSWORD in .env.local). Needs the designer
// (npm run dev) and the broker (npm run hil:broker) for step 5.

const fs = require("fs")
const path = require("path")
const { spawnSync, execFileSync } = require("child_process")
const { send } = require("../usb-touch")
const { forPort, item, sleep } = require("../device-settings-ui")

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const DEVICE = opt("device", "192.168.1.117")
const PORT = opt("port", "COM3")
const DEVICE_ID = opt("device-id", "waveshare-touch-lcd-4v3b")
const REPO_ROOT = path.join(__dirname, "..", "..")

function envLocal() {
  const env = {}
  const file = path.join(REPO_ROOT, ".env.local")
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

const { ui, until, tapItem, type, clearLine } = forPort(PORT)
let failed = 0
const result = (ok, what) => {
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
}

async function main() {
  if (process.env.SCHALTLI_FACTORY_FLASH !== "1") {
    console.warn("SKIPPED - erases the whole chip; arm it with SCHALTLI_FACTORY_FLASH=1")
    process.exit(2)
  }
  if (!PASSWORD) {
    console.warn("SKIPPED - no SCHALTLI_HOME_WIFI_PASSWORD in .env.local")
    process.exit(2)
  }
  // The broker to type in: --broker, or the one the settings show now.
  let broker = opt("broker", null)
  if (!broker) {
    const page = ui()
    const detail = item(page, "MQTT")?.detail ?? ""
    broker = /^([^ ]+:\d+)/.exec(detail)?.[1] ?? null
  }
  if (!broker) {
    console.warn("SKIPPED - no broker known: pass --broker <host:port>")
    process.exit(2)
  }
  const [brokerHost, brokerPort] = broker.split(":")
  console.log(`  the broker to set up: ${broker}`)

  // --- 1. Erased, the factory image written
  console.log("  1. the whole chip erased, the factory image written")
  const flash = spawnSync(process.execPath, [path.join(REPO_ROOT, "hil", "factory-flash", "run.js"), "--device", DEVICE_ID, "--port", PORT, "--no-ap"], {
    stdio: "inherit",
    env: process.env,
  })
  if (flash.status !== 0) throw new Error(`factory-flash/run.js failed (exit ${flash.status})`)
  await sleep(5000)

  // --- 2. The status screen, no access point
  console.log("  2. the status screen of an empty board")
  let page = await until((p) => p.page === "main" && item(p, "WiFi")?.detail === "Not set up", 30000)
  result(page?.page === "main", `it starts on the status screen: «${page?.page}»`)
  result(item(page, "WiFi")?.detailTone === "alarm", `WiFi «${item(page, "WiFi")?.detail}» in red`)
  result(item(page, "MQTT")?.detail === "Not set up" && item(page, "MQTT")?.detailTone === "alarm", `MQTT «${item(page, "MQTT")?.detail}» in red`)
  result(!item(page, "Close"), "no «Close»: no project")
  try {
    const seen = execFileSync("netsh", ["wlan", "show", "networks"], { encoding: "utf8", timeout: 15000 })
    result(!new RegExp(`${DEVICE_ID}-setup`).test(seen), `no «${DEVICE_ID}-setup» access point in the air`)
  } catch {
    console.log("  (this PC has no WiFi to look for an access point with - skipped)")
  }

  // --- 3. WiFi through the settings
  console.log("  3. WiFi through the settings")
  await tapItem(page, "Schaltli is running") // wakes a dark display
  await tapItem(page, "WiFi")
  page = await until((p) => p.page === "wifi" && p.items.some((i) => i.kind === "network" && i.label === SSID), 40000)
  // A scan can miss it on a weak board: «Scan» again, three times (as settings-wifi.js).
  for (let again = 0; again < 3 && !page?.items.some((i) => i.kind === "network" && i.label === SSID); again++) {
    await tapItem(page, "Scan", 1500)
    page = await until((p) => p.page === "wifi" && p.items.some((i) => i.kind === "network" && i.label === SSID), 20000)
  }
  const row = page?.items.find((i) => i.kind === "network" && i.label === SSID)
  if (!row) throw new Error(`«${SSID}» is not in the list`)
  await tapItem(page, SSID, 0)
  await sleep(1000)
  await type(PASSWORD)
  await tapItem(ui(), "OK", 1500)
  page = await until((p) => p.page === "main" && item(p, "WiFi")?.detailTone === "good", 60000)
  result(item(page, "WiFi")?.detailTone === "good", `WiFi green: «${item(page, "WiFi")?.detail}»`)

  // --- 4. The broker through the settings
  console.log("  4. the broker through the settings")
  await tapItem(page, "MQTT")
  page = await until((p) => p.page === "mqtt", 8000)
  await tapItem(page, "Host")
  await clearLine()
  await type(brokerHost)
  await tapItem(ui(), "OK", 900)
  if (brokerPort && brokerPort !== "1883") {
    await tapItem(ui(), "Port")
    await clearLine()
    await type(brokerPort)
    await tapItem(ui(), "OK", 900)
  }
  await tapItem(ui(), "Save", 1500)
  page = await until((p) => p.page === "main" && item(p, "MQTT")?.detailTone === "good", 30000)
  result(item(page, "MQTT")?.detail === `${broker} - connected`, `MQTT green: «${item(page, "MQTT")?.detail}»`)

  // --- 5. A project over MQTT
  console.log("  5. a project deployed over MQTT")
  const { HIL_PASSWORD } = require("../device-auth")
  const on = send(PORT, `hil-on ${HIL_PASSWORD}`)
  if (!/test interface on/.test(on)) throw new Error(`hil-on was not taken: ${on.trim().slice(0, 80)}`)
  await sleep(25000)
  const deploy = spawnSync(process.execPath, ["-r", path.join(REPO_ROOT, "hil", "device-auth.js"), path.join(REPO_ROOT, "hil", "deploy-check.js"), "--device", DEVICE], {
    stdio: "inherit",
    env: process.env,
    cwd: REPO_ROOT,
  })
  result(deploy.status === 0, `deploy-check.js: the designer's deploy over MQTT landed (exit ${deploy.status})`)
  page = await until((p) => p.page === "none", 20000)
  result(page?.page === "none", `the board runs the project, the settings closed: «${page?.page}»`)

  console.log(failed ? `FAIL - the first setup of ${DEVICE_ID}` : `PASS - the first setup of ${DEVICE_ID}: erased to WiFi, broker and project with no phone and no access point`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
