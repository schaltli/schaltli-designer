// A board taken along to another place (#96): the WiFi it knows is not there,
// so it is trying to connect all the time - and the WiFi page has to find the
// networks that are, or there is no way into the new one.
//
//   node -r ./hil/device-auth.js hil/settings-wifi-away.js --device 192.168.1.117 --port COM3 [--ring tap|key]
//
// Before #96 the search was refused while the board was connecting, and the
// page said «No network found» at once. hil/settings-wifi-late.js does not
// see it: there WiFi.begin() is held back and nothing is connecting.
//
//  1. A network that does not exist is stored over the network (POST
//     /api/wifi); the board restarts and opens its settings.
//  2. Three searches, each with networks in the list and this bench's among
//     them.
//  3. The page left in the middle of a search: the board goes on trying its
//     stored network afterwards.
//  4. Into the bench's network through the page - with a project installed,
//     whose settings opened by themselves - and still there after a restart:
//     the new network was saved.
//
// The project is the smoke test's six screens and stays installed. Everything
// after step 1 goes over USB. A run stopped halfway leaves the board away
// from its network; the next run brings it back through the page first. Exit 2
// when the board cannot be reached or no SCHALTLI_HOME_WIFI_PASSWORD is set.

const path = require("path")
const { execFileSync } = require("child_process")
const { send } = require("./usb-touch")
const { forPort, item, sleep, boardOf, homeWifi, installSmokeProject } = require("./device-settings-ui")

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const DEVICE = opt("device", "192.168.1.117")
const PORT = opt("port", "COM3")
const BASE = `http://${DEVICE}`
const AWAY = "schaltli-hil-not-here"
const HOME = homeWifi()

let failed = 0
const result = (ok, what) => {
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
}

const { ui, until, tapItem, wake, joinWifi } = forPort(PORT)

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

const networksOf = (page) => (page?.items ?? []).filter((i) => i.kind === "network").map((i) => i.label)
const searched = (p) => p.page === "wifi" && !item(p, "Looking for networks...")
const isAway = (page) => (item(page, "WiFi")?.detail ?? "").includes(AWAY)

// The main page, from the WiFi page or a darkened display's.
async function mainPage() {
  let page = ui()
  if (page?.page === "wifi") await tapItem(page, "Back")
  return until((p) => p.page === "main", 15000)
}

// How often the board called WiFi.begin() itself since it started.
function retries() {
  const m = /(\d+) own retr/.exec(send(PORT, "hil-diag", 4000))
  return m ? Number(m[1]) : null
}

async function main() {
  if (!HOME.password) {
    console.warn("SKIPPED - no SCHALTLI_HOME_WIFI_PASSWORD in .env.local")
    process.exit(2)
  }
  if (!(await reachable())) {
    // Not joined to anything, says the board over USB: an earlier run
    // stopped halfway. Its settings may have closed with the display since,
    // so it starts again, which opens them.
    if (!/wifi status [^3]/.test(send(PORT, "hil-diag", 4000))) {
      console.warn(`SKIPPED - ${DEVICE} unreachable (switched on? node hil/test-interface.js on)`)
      process.exit(2)
    }
    console.log("  still away from an earlier run: back through the page first")
    execFileSync("node", [path.join(__dirname, "test-interface.js"), "reset", "--port", PORT], { stdio: "inherit" })
    await sleep(5000)
    await until((p) => p.page === "main" && !!item(p, "WiFi"), 45000, 500)
    await wake()
    await sleep(1500)
    await joinWifi(HOME.ssid, HOME.password)
    if (!(await waitReachable(60000))) throw new Error("the board did not come back on its network through the page")
  }
  const board = await boardOf(DEVICE)
  console.log(`  ${board.deviceId}, ${board.width}×${board.height}`)
  await installSmokeProject(BASE, board.deviceId)

  // --- 1. Its network is not here
  console.log(`  1. «${AWAY}» stored, a network that does not exist`)
  await fetch(`${BASE}/api/wifi`, {
    method: "POST",
    body: new URLSearchParams({ ssid: AWAY, password: "nobody-is-here" }),
    signal: AbortSignal.timeout(10000),
  }).then((r) => {
    if (!r.ok) throw new Error(`the network was refused: ${r.status}`)
  })
  await sleep(4000)
  // Either wording - «Connecting to …», then «… does not answer»: a display
  // left alone goes dark after «Idle after» (15 s from the factory) and
  // closes the settings.
  let page = await until((p) => p.page === "main" && isAway(p), 45000, 500)
  result(isAway(page), `the settings opened by themselves: WiFi «${item(page, "WiFi")?.detail}»`)

  // --- 2. The search finds what is here
  console.log("  2. three searches while it keeps trying")
  // The page grows a line in its first second; the title stays put.
  await wake()
  await sleep(1500)
  await tapItem(ui(), "WiFi", 300)
  let homeSeen = false
  for (let i = 1; i <= 3; i++) {
    if (i > 1) await tapItem(ui(), "Scan", 300)
    page = await until(searched, 30000, 500)
    const names = networksOf(page)
    homeSeen ||= names.includes(HOME.ssid)
    const said = names.length ? `${names.length} on the page` : (page?.items ?? []).map((x) => x.label).join(" / ")
    result(names.length > 0, `search ${i}: ${said}`)
  }
  result(homeSeen, `«${HOME.ssid}» among them`)

  // --- 3. The page left in the middle of a search
  console.log("  3. «Back» in the middle of a search")
  await tapItem(ui(), "Scan", 0)
  await tapItem(ui(), "Back", 500)
  const before = retries()
  if (before === null) console.log("  (this board's hil-diag does not count its retries - skipped)")
  else {
    // One is due every 15 s (WiFiSupervisor::RETRY_INTERVAL_MS).
    let after = before
    for (const deadline = Date.now() + 40000; after <= before && Date.now() < deadline; ) {
      await wake() // or the display goes dark and the settings close
      await sleep(3000)
      after = retries() ?? after
    }
    result(after > before, `it goes on trying its own network: ${before} retries, then ${after}`)
  }

  // --- 4. Into the network that is here
  console.log("  4. into the bench's network, through the page")
  await mainPage()
  await joinWifi(HOME.ssid, HOME.password, result)
  result(await waitReachable(60000), `on the network at ${DEVICE}`)
  await sleep(3000)
  // The restart latewifi does; one second of holding back is over in the boot.
  await fetch(`${BASE}/api/debug?set=latewifi=1`, { signal: AbortSignal.timeout(8000) }).catch(() => {})
  await sleep(8000)
  result(await waitReachable(60000), "still there after a restart: the new network was saved")

  console.log(failed ? "FAIL - a board away from its WiFi" : "PASS - a board away from its WiFi: it finds the networks that are there and keeps the one picked")
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
