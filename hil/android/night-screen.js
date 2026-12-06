// The night screen in the app (docs/2026-12-06-night-screen.md, #91), what
// hil/night-screen.js checks on a board:
//
//  1. «Then» a screen: after «Idle after» the app shows it, its window at
//     «Idle brightness», the display state `idle`.
//  2. The first tap only wakes: back on the screen before («Last screen»),
//     the system's brightness, `on`.
//  3. The command `idle` does it at once; `display-off` from the night
//     screen is dark (`off`); a tap wakes from there to the screen before.
//  4. «On wake» a screen: a wake lands there, and so does a restart.
//  5. A «Then» screen the project lacks: Display off, as before (`off`).
//
//   node -r ./hil/device-auth.js hil/android/night-screen.js
//
// The phone gets the comprehensive fixture (hil/android/fixtures); its
// Display settings are put back at the end. Exit 2 when no phone has its
// test interface on.

const fs = require("fs")
const path = require("path")
const mqtt = require("mqtt")
const JSZip = require("jszip")
const phone = require("./phone")
const { findPhone, deploy } = require("./bundle-deploy")
const { connect, defaultName, sleep } = require("../device-name-mqtt")

const MQTT_URL = process.env.HIL_MQTT_URL || "mqtt://localhost:1883"
const FIXTURE = path.join(__dirname, "fixtures", "comprehensive-test.zip")
const IDLE_S = 6

let failed = 0
const result = (ok, what) => {
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
}
const setDisplay = (form) => phone.request("/api/device-settings", { method: "POST", form })
const view = async () => {
  const d = await phone.debug()
  return { state: d.idleState, screen: d.screen, brightness: d.screenBrightness, d }
}
async function untilView(test, ms) {
  const deadline = Date.now() + ms
  let v
  for (;;) {
    v = await view().catch(() => ({ state: "unreachable" }))
    if (test(v) || Date.now() > deadline) return v
    await sleep(400)
  }
}

async function main() {
  let id
  try {
    id = (await phone.phone(MQTT_URL)).deviceId
  } catch (err) {
    console.warn(`SKIPPED - ${err.message}`)
    process.exit(2)
  }
  const client = mqtt.connect(MQTT_URL, { connectTimeout: 5000, reconnectPeriod: 0 })
  await new Promise((resolve, reject) => {
    client.once("connect", resolve)
    client.once("error", reject)
  })
  const found = await findPhone(client)
  if (!found) {
    console.warn(`SKIPPED - no Android phone online on ${MQTT_URL}`)
    process.exit(2)
  }
  console.log(`=== the night screen (phone ${id}) ===`)
  const before = (await phone.debug())
  const m = await connect()
  const set = await m.nameSet(id, "")
  const name = set?.name || defaultName(id)
  const stateIs = async (want, what, ms = 10000) => {
    const got = await m.until(m.stateTopic(name), (v) => want.includes(v), ms)
    result(want.includes(got), `${what}: state "${got}"`)
  }
  const d0 = await phone.debug()
  const tap = async () => {
    await phone.tap(d0.width / 2, d0.height / 2)
    await sleep(1200)
  }

  try {
    console.log("  installing the comprehensive fixture")
    const bytes = fs.readFileSync(FIXTURE)
    const project = JSON.parse(await (await JSZip.loadAsync(bytes)).file("project.json").async("string"))
    const status = await deploy(client, MQTT_URL, found.instanceId, bytes)
    if (!["applied", "up_to_date"].includes(status.state)) throw new Error(`deploy: ${JSON.stringify(status)}`)
    const START = project.mainRow[0]
    const NIGHT = "screen-12"
    const WAKE = "screen-3"
    await setDisplay({ displayOffSeconds: IDLE_S, nightScreenId: NIGHT, idleScreenId: "", idleBrightness: 25 })
    // Back on the start screen: a restart starts there with «On wake» empty.
    await phone.restart()
    let v = await untilView((x) => x.screen === START, 15000)
    if (v.screen !== START) throw new Error(`not on ${START} after the restart: ${v.screen}`)

    // 1. Idle: the night screen at the idle brightness.
    console.log("  1. the night screen after the idle time")
    v = await untilView((x) => x.state === "night" && x.screen === NIGHT, (IDLE_S + 10) * 1000)
    result(v.state === "night" && v.screen === NIGHT, `after ${IDLE_S} s: ${v.state} on ${v.screen} (want night on ${NIGHT})`)
    result(Math.abs(v.brightness - 0.25) < 0.01, `the window at «Idle brightness» (${v.brightness})`)
    await stateIs(["idle"], "the night screen reports idle")

    // 2. The tap only wakes, back where it was.
    console.log("  2. a tap wakes to the last screen")
    await tap()
    v = await view()
    result(v.state === "awake" && v.screen === START, `woke: ${v.state} on ${v.screen} (want awake on ${START})`)
    result(v.brightness === -1, `the system's brightness again (${v.brightness})`)
    await stateIs(["on"], "awake again")

    // 3. `idle`, `display-off` from the night screen, a tap.
    console.log("  3. the command idle, display-off, a tap")
    await m.command(name, "idle")
    v = await untilView((x) => x.state === "night" && x.screen === NIGHT, 8000)
    result(v.state === "night" && v.screen === NIGHT, `idle at once: ${v.state} on ${v.screen}`)
    await stateIs(["idle"], "idle by command")
    await m.command(name, "dim 50")
    await sleep(800)
    v = await view()
    result(Math.abs(v.brightness - 0.5) < 0.01, `dim 50 on the night screen: the window at 50 % (${v.brightness})`)
    await m.command(name, "display-off")
    v = await untilView((x) => x.state === "dark", 8000)
    result(v.state === "dark" && v.brightness === 0, `display-off on the night screen: ${v.state}, brightness ${v.brightness}`)
    await stateIs(["off"], "dark")
    await tap()
    v = await view()
    result(v.state === "awake" && v.screen === START, `a tap from dark: ${v.state} on ${v.screen} (want ${START})`)
    result(v.brightness === -1, `dim on the night screen held only until the wake (${v.brightness})`)
    await stateIs(["on"], "lit again")

    // 4. «On wake» a screen: wakes there, starts there.
    console.log("  4. On wake a screen")
    await setDisplay({ idleScreenId: WAKE })
    await m.command(name, "idle")
    await untilView((x) => x.state === "night", 8000)
    await tap()
    v = await view()
    result(v.state === "awake" && v.screen === WAKE, `woke to «On wake»: ${v.screen} (want ${WAKE})`)
    await setDisplay({ displayOffSeconds: 300 })
    await phone.restart()
    v = await untilView((x) => x.screen === WAKE, 15000)
    result(v.screen === WAKE, `started on «On wake»: ${v.screen} (want ${WAKE})`)
    await setDisplay({ idleScreenId: "", displayOffSeconds: IDLE_S })

    // 5. A night screen the project lacks: Display off.
    console.log("  5. a night screen the project lacks")
    await setDisplay({ nightScreenId: "no-such-screen" })
    await sleep(500)
    await m.command(name, "idle")
    v = await untilView((x) => x.state !== "awake", 8000)
    result(v.state === "dark" && v.screen === WAKE, `«Then» missing: ${v.state} on ${v.screen} (want dark on ${WAKE})`)
    await stateIs(["off"], "Display off")
    await tap()
  } finally {
    await setDisplay({
      displayOffSeconds: before.displayOffSeconds ?? 60,
      idleScreenId: before.startScreenId ?? "",
      nightScreenId: before.nightScreenId ?? "",
      idleBrightness: before.idleBrightness ?? 25,
    }).catch(() => {})
    await m.command(name, "display-on").catch(() => {})
    await m.end().catch(() => {})
    client.end()
  }
  console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed")
  process.exit(failed ? 1 : 0)
}

main().catch((err) => {
  console.error(`FAILED: ${err.message}`)
  process.exit(1)
})
