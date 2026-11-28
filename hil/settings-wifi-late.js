// A WiFi that does not answer at boot (designer docs/2026-11-18-device-settings.md
// decision 5; tasks/device-settings-todo.md K1): the board does not wait for
// it and opens no access point - it shows the device settings' main page, the
// WiFi entry saying it is connecting or does not answer, while it keeps
// trying; when the WiFi comes, the settings close by themselves and the
// project is back.
//
//   node -r ./hil/device-auth.js hil/settings-wifi-late.js --device 192.168.1.114 --port COM4
//
// The WiFi is held back with GET /api/debug?set=latewifi=<s> (the board
// restarts and calls WiFi.begin() that much later, longer than its boot
// waits), which stands in for a router switched off. The project is the
// smoke test's six screens (hil/waveshare/fixtures) made the board's own; it
// stays installed. The page is read over USB (`hil-ui`), which answers with
// no network. Exit 2 when the board cannot be reached or has no such hook.

const { forPort, item, sleep, boardOf, installSmokeProject } = require("./device-settings-ui")

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const DEVICE = opt("device", "192.168.1.114")
const PORT = opt("port", "COM4")
const SECONDS = Number(opt("seconds", "45"))
const BASE = `http://${DEVICE}`

const { until } = forPort(PORT)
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

async function main() {
  if (!(await reachable())) {
    console.warn(`SKIPPED - ${DEVICE} unreachable (switched on? node hil/test-interface.js on)`)
    process.exit(2)
  }
  const board = await boardOf(DEVICE)
  console.log(`  ${board.deviceId}, ${board.width}×${board.height}`)
  console.log("  installing the smoke test's six screens")
  await installSmokeProject(BASE, board.deviceId)
  let page = await until((p) => p.page === "none", 15000)
  result(page?.page === "none", `the project runs, no settings open: «${page?.page}»`)

  const r = await fetch(`${BASE}/api/debug?set=latewifi=${SECONDS}`, { signal: AbortSignal.timeout(10000) })
  const body = await r.text()
  if (!/restarting with WiFi held back/.test(body)) {
    console.warn(`SKIPPED - ${DEVICE} has no ?set=latewifi hook`)
    process.exit(2)
  }
  const restartedAt = Date.now()
  console.log(`  restarted with the WiFi held back ${SECONDS} s`)
  await sleep(4000)

  // --- No WiFi: the settings, not an access point
  page = await until((p) => p.page === "main", 30000)
  const waited = Math.round((Date.now() - restartedAt) / 1000)
  result(page?.page === "main", `the settings' main page while the WiFi is missing (${waited} s after the restart): «${page?.page}»`)
  const wifi = item(page, "WiFi")
  result(/^Connecting to |does not answer$/.test(wifi?.detail ?? ""), `the WiFi entry says so: «${wifi?.detail}»`)
  result(!!item(page, "Close"), "«Close» is there: the project is behind them")
  result(!(await reachable()), "not on the network meanwhile: it is the WiFi that is missing")

  // --- The WiFi back: the project back, by itself
  page = await until((p) => p.page === "none", (SECONDS + 40) * 1000, 2000)
  const back = Math.round((Date.now() - restartedAt) / 1000)
  result(page?.page === "none", `the WiFi up, the settings closed by themselves (${back} s after the restart): «${page?.page}»`)
  let held = false
  for (let i = 0; i < 15 && !held; i++) {
    try {
      const text = await (await fetch(`${BASE}/api/debug`, { signal: AbortSignal.timeout(5000) })).text()
      held = text.includes(`"lateWifiBootSeconds":${SECONDS}`) || text.includes(`wifi held back ${SECONDS} s at boot`)
    } catch {}
    if (!held) await sleep(2000)
  }
  result(held, "on the network again, from the held-back boot")

  console.log(failed ? "FAIL - the board with its WiFi missing at boot" : "PASS - the board without its WiFi: the settings, then the project when it comes")
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
