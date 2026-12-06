// The night screen on a board (docs/2026-12-06-night-screen.md, #91):
//
//  1. «Then» a screen: after the idle time the board shows it, lit, and its
//     display state says `idle`.
//  2. The first touch only wakes: back on the screen it showed before
//     («Last screen»), the state `on` again (`dim n` where a level is kept).
//  3. The command `idle` does it at once; `display-off` on the night screen
//     makes it dark (`off`); a touch wakes from there to the screen before.
//  4. «On wake» a screen: a wake lands there, and so does a restart.
//  5. A «Then» screen the project lacks: Display off, as before (`off`).
//  6. AMOLED only (the board answers ?set=saver=): the screen saver after a
//     shortened 24 h (`?set=saver=<s>`), the state still `on`, a touch wakes.
//  E-paper (the PaperS3) has no light: «Display off» leaves the picture, its
//  state is `on` or `idle`, never `off`.
//
//   node -r ./hil/device-auth.js hil/night-screen.js --device 192.168.1.117
//
// The board gets the smoke test's six screens (hil/waveshare/fixtures); its
// Display settings are put back at the end. Taps over /api/touch, the
// board's screen and idle state from /api/debug, its display state from the
// broker. Exit 2 when the board cannot be reached.

const { sleep, boardOf, installSmokeProject } = require("./device-settings-ui")
const { instanceAt } = require("./device-mqtt")
const { loadDdf } = require("./conformance/ddf")
const { connect, defaultName } = require("./device-name-mqtt")

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const DEVICE = opt("device", "192.168.1.117")
const BASE = `http://${DEVICE}`
// Short enough to wait for, long enough for a request between two steps.
const IDLE_S = 6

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
async function settings() {
  return (await fetch(`${BASE}/api/device-settings`, { signal: AbortSignal.timeout(8000) })).json()
}
async function setSettings(fields) {
  const r = await fetch(`${BASE}/api/device-settings`, { method: "POST", body: new URLSearchParams(fields), signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(`device-settings ${JSON.stringify(fields)}: HTTP ${r.status} ${await r.text()}`)
}
// The board's own view: its idle state and the screen it shows. The RGB
// boards write a line («idle state night, then "…" at 25 %, screen 3»), the
// knob and the PaperS3 the same fields in their JSON.
async function idleView() {
  const text = await (await fetch(`${BASE}/api/debug`, { signal: AbortSignal.timeout(8000) })).text()
  const line = /idle state (\w+), then "[^"]*" at \d+ %, screen (-?\d+)/.exec(text)
  if (line) return { state: line[1], screen: Number(line[2]) }
  const json = /"idleState":"(\w+)"[\s\S]*?"currentScreen":(-?\d+)/.exec(text)
  if (json) return { state: json[1], screen: Number(json[2]) }
  return { state: "unknown", screen: -2 }
}
async function untilView(test, ms) {
  const deadline = Date.now() + ms
  let view
  for (;;) {
    view = await idleView()
    if (test(view) || Date.now() > deadline) return view
    await sleep(500)
  }
}

async function main() {
  if (!(await reachable())) {
    console.warn(`SKIPPED - ${DEVICE} unreachable (switched on? node hil/test-interface.js on)`)
    process.exit(2)
  }
  const ddf = await loadDdf(DEVICE)
  const board = await boardOf(DEVICE)
  // An AMOLED answers ?set=saver= (its screen saver); others do not know it.
  const amoled = /saver after/.test(await (await fetch(`${BASE}/api/debug?set=saver=86400`, { signal: AbortSignal.timeout(5000) })).text())
  const clientId = await instanceAt(DEVICE)
  if (!clientId) {
    console.log(`SKIPPED - no board with its test interface at ${DEVICE} on the broker`)
    process.exit(2)
  }
  console.log(`=== the night screen (${ddf.deviceId} at ${DEVICE}) ===`)
  const before = await settings()
  const m = await connect()
  // The name the board answers to: its own, as named or by default.
  const set = await m.nameSet(clientId, "")
  const name = set?.name || defaultName(clientId)
  const stateTopic = m.stateTopic(name)
  const stateIs = async (want, what, ms = 10000) => {
    const got = await m.until(stateTopic, (v) => want.includes(v), ms)
    result(want.includes(got), `${what}: state "${got}"`)
  }
  const lit = board.paper ? ["on"] : ["on", "dim 30", "dim 50", "dim 100"]

  const ti = ddf.testInterface
  const switchTo = async (index) => {
    const r = await fetch(ti.screenSwitchUrl, {
      method: ti.screenSwitchMethod || "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `index=${index}`,
      signal: AbortSignal.timeout(20000),
    })
    if (!r.ok) throw new Error(`screen switch to ${index}: HTTP ${r.status}`)
    await sleep(board.paper ? 3000 : 800)
  }
  const touch = async (down) => {
    const [x, y] = board.empty
    const r = await fetch(`${BASE}/api/touch?x=${x}&y=${y}&down=${down ? 1 : 0}`, { method: "POST", signal: AbortSignal.timeout(5000) })
    if (!r.ok) throw new Error(`/api/touch answered ${r.status}`)
  }
  const tap = async () => {
    await touch(true)
    await sleep(board.paper ? 1200 : 120)
    await touch(false)
    await sleep(board.paper ? 3000 : 1200)
  }

  try {
    console.log("  installing the smoke test's six screens")
    await installSmokeProject(BASE, ddf.deviceId)
    const screens = (await settings()).screens
    const NIGHT = 3
    const START = 1
    await setSettings({ displayOffAfterSeconds: String(IDLE_S), nightScreenId: screens[NIGHT].id, idleScreenId: "", idleBrightness: "25" })
    await switchTo(START)

    // 1. Idle: the night screen, lit.
    console.log("  1. the night screen after the idle time")
    let v = await untilView((x) => x.state === "night", (IDLE_S + 10) * 1000)
    result(v.state === "night" && v.screen === NIGHT, `after ${IDLE_S} s: ${v.state} on screen ${v.screen} (want night on ${NIGHT})`)
    await stateIs(["idle"], "the night screen reports idle")

    // 2. The touch only wakes, back where it was.
    console.log("  2. a touch wakes to the last screen")
    await tap()
    v = await idleView()
    result(v.state === "awake" && v.screen === START, `woke: ${v.state} on screen ${v.screen} (want awake on ${START})`)
    await stateIs(lit, "awake again")

    // 3. `idle`, then `display-off` from the night screen, then a touch.
    console.log("  3. the command idle, display-off, a touch")
    await m.command(name, "idle")
    v = await untilView((x) => x.state === "night", 8000)
    result(v.state === "night" && v.screen === NIGHT, `idle at once: ${v.state} on ${v.screen}`)
    await stateIs(["idle"], "idle by command")
    if (!board.paper) {
      await m.command(name, "display-off")
      v = await untilView((x) => x.state === "dark", 8000)
      result(v.state === "dark", `display-off on the night screen: ${v.state}`)
      await stateIs(["off"], "dark")
      await tap()
      v = await idleView()
      result(v.state === "awake" && v.screen === START, `a touch from dark: ${v.state} on screen ${v.screen} (want ${START})`)
      await stateIs(lit, "lit again")
    } else {
      await tap()
      v = await idleView()
      result(v.state === "awake" && v.screen === START, `a touch: ${v.state} on screen ${v.screen} (want ${START})`)
    }

    // 4. «On wake» a screen: wakes there, boots there.
    console.log("  4. On wake a screen")
    const WAKE = 4
    await setSettings({ idleScreenId: screens[WAKE].id })
    await switchTo(START)
    await m.command(name, "idle")
    await untilView((x) => x.state === "night", 8000)
    await tap()
    v = await idleView()
    result(v.state === "awake" && v.screen === WAKE, `woke to «On wake»: screen ${v.screen} (want ${WAKE})`)
    // Long enough not to idle again before it is looked at after the boot.
    await setSettings({ displayOffAfterSeconds: "300" })
    await switchTo(START)
    await m.command(name, "restart")
    await sleep(8000)
    for (let i = 0; i < 30 && !(await reachable()); i++) await sleep(2000)
    await sleep(3000)
    v = await idleView()
    result(v.screen === WAKE, `booted on «On wake»: screen ${v.screen} (want ${WAKE})`)
    await setSettings({ idleScreenId: "", displayOffAfterSeconds: String(IDLE_S) })

    // 5. A night screen the project lacks: Display off.
    console.log("  5. a night screen the project lacks")
    await setSettings({ nightScreenId: "no-such-screen" })
    await switchTo(START)
    await m.command(name, "idle")
    if (!board.paper) {
      v = await untilView((x) => x.state !== "awake", 8000)
      result(v.state === "dark" && v.screen === START, `«Then» missing: ${v.state} on ${v.screen} (want dark on ${START})`)
      await stateIs(["off"], "Display off")
    } else {
      // «Display off» on e-paper leaves the picture: nothing to wake from.
      await sleep(4000)
      v = await idleView()
      result(v.state === "awake" && v.screen === START, `«Then» missing on e-paper: ${v.state} on ${v.screen} (want awake on ${START})`)
      await stateIs(["on"], "e-paper keeps its picture: never off")
    }
    await tap()
    await setSettings({ nightScreenId: screens[NIGHT].id })

    // 6. The AMOLED's own protection.
    if (amoled) {
      console.log("  6. the screen saver")
      await fetch(`${BASE}/api/debug?set=saver=8`, { signal: AbortSignal.timeout(5000) })
      await m.command(name, "idle")
      v = await untilView((x) => x.state === "saver", 20000)
      result(v.state === "saver", `the saver after the shortened time: ${v.state}`)
      await stateIs(lit, "the saver is lit: on")
      await tap()
      v = await idleView()
      result(v.state === "awake" && v.screen === START, `a touch wakes from the saver: ${v.state} on ${v.screen}`)
      await fetch(`${BASE}/api/debug?set=saver=86400`, { signal: AbortSignal.timeout(5000) })
    }
  } finally {
    await setSettings({
      displayOffAfterSeconds: String(before.displayOffAfterSeconds),
      idleScreenId: before.idleScreenId ?? "",
      nightScreenId: before.nightScreenId ?? "",
      idleBrightness: String(before.idleBrightness ?? 25),
    }).catch(() => {})
    await m.client.endAsync().catch(() => {})
  }
  console.log(failed ? `FAIL - ${DEVICE}: ${failed} night screen check(s) failed` : `PASS - ${DEVICE}: the night screen`)
  process.exit(failed ? 1 : 0)
}

main().catch((err) => {
  console.error(`FAILED: ${err.message}`)
  process.exit(1)
})
