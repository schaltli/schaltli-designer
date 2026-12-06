// The commands to a board by its name (docs/2026-12-02-device-name-and-
// commands.md, #88; contract §4 «Device name and device commands»):
//
//  1. display-off / display-on / dim / dim 0 / dim 100 on
//     schaltli/cmnd/device/<name>, each answered by the retained state on
//     schaltli/state/device/<name>/display - `dim n` only where the DDF
//     declares `dimming`, `on` elsewhere; the level kept through dark.
//  2. A touch on the dark panel lights it and says so.
//  3. With --all only (test-all's finale): .../all reaches it; restart to
//     all does nothing.
//  4. restart restarts it; a retained restart restarts it once and is gone
//     from the broker after (the board empties it before it subscribes).
//  5. After a rename the old topic is dead, the old state emptied, the new
//     ones live.
//  A board with no light (the PaperS3): restart only, no display state.
//  The default name and a lit panel at full again at the end.
//
//   node -r ./hil/device-auth.js hil/device-commands.js --device 192.168.1.117 --port COM3
//
// Exit 2 when the board cannot be reached.

const { send, tap } = require("./usb-touch")
const { sleep, boardOf } = require("./device-settings-ui")
const { instanceAt } = require("./device-mqtt")
const { loadDdf } = require("./conformance/ddf")
const { connect, defaultName, backOnTheNetwork } = require("./device-name-mqtt")

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const DEVICE = opt("device", "192.168.1.117")
const PORT = opt("port", "COM3")
// --all: only the commands to schaltli/cmnd/device/all (they reach every
// board, so test-all runs them after the lanes, never beside another board's
// test).
const ALL = args.includes("--all")

let failed = 0
const result = (ok, what) => {
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
}

async function uptimeMs() {
  for (let i = 0; i < 4; i++) {
    const m = /uptime (\d+) ms/.exec(send(PORT, "hil-diag", 5000) || "")
    if (m) return Number(m[1])
    await sleep(1000)
  }
  return -1
}

async function main() {
  const clientId = await instanceAt(DEVICE)
  if (!clientId) {
    console.log(`SKIPPED - no board with its test interface at ${DEVICE} on the broker`)
    process.exit(2)
  }
  const ddf = await loadDdf(DEVICE)
  const features = ddf.supportedFeatures || []
  if (!features.includes("device-commands")) {
    result(false, `the DDF declares device-commands (${features.join(", ")})`)
    process.exit(1)
  }
  const board = await boardOf(DEVICE)
  const canDim = features.includes("dimming")
  const hasLight = !board.paper
  const m = await connect()
  let name = defaultName(clientId)
  const set = await m.nameSet(clientId, "")
  result(set?.ok === true && set.name === name, `named by its default ${name}`)
  await sleep(2000)
  const state = () => m.last.get(m.stateTopic(name))
  const stateIs = async (want, what, ms = 8000) => {
    const got = await m.until(m.stateTopic(name), (v) => v === want, ms)
    result(got === want, `${what}: state "${got}"`)
  }
  console.log(`${clientId} at ${DEVICE}: ${hasLight ? (canDim ? "dims" : "lights at full only") : "no light"}`)

  try {
    if (ALL) {
      // 3. To all - after the lanes only (test-all's finale): every board on
      // the broker hears it, and a board in the middle of its own settings
      // test going dark breaks that test.
      if (hasLight) {
        await m.client.publishAsync("schaltli/cmnd/device/all", "display-off", { qos: 1 })
        await stateIs("off", "display-off to all")
        await m.client.publishAsync("schaltli/cmnd/device/all", "display-on", { qos: 1 })
        await stateIs("on", "display-on to all")
      }
      const before = await uptimeMs()
      await m.client.publishAsync("schaltli/cmnd/device/all", "restart", { qos: 1 })
      await sleep(5000)
      const after = await uptimeMs()
      result(after > before, `restart to all does nothing (uptime ${before} -> ${after})`)
      return
    }
    if (hasLight) {
      // 1. On, off, levels.
      await m.command(name, "display-on")
      await stateIs("on", "display-on")
      await m.command(name, "display-off")
      await stateIs("off", "display-off")
      await m.command(name, "display-on")
      await stateIs("on", "display-on again")
      await m.command(name, "dim 30")
      await stateIs(canDim ? "dim 30" : "on", "dim 30")
      await m.command(name, "display-off")
      await stateIs("off", "display-off after dim")
      await m.command(name, "display-on")
      await stateIs(canDim ? "dim 30" : "on", "lit again at the kept level")
      await m.command(name, "dim 0")
      await stateIs("off", "dim 0 is off")
      await m.command(name, "display-on")
      await stateIs(canDim ? "dim 30" : "on", "dim 0 kept the level")
      await m.command(name, "nonsense")
      await sleep(1500)
      result(state() === (canDim ? "dim 30" : "on"), `an unknown command changes nothing (${state()})`)
      await m.command(name, "dim 100")
      await stateIs("on", "dim 100 is full")

      // 2. A touch on the dark panel.
      await m.command(name, "display-off")
      await stateIs("off", "dark for the touch")
      tap(PORT, ...board.empty)
      await stateIs("on", "a touch lights it", 8000)

    } else {
      // No light (docs/2026-12-06-night-screen.md, decision 12): the state is
      // `on` (or `idle` on its night screen), display-off changes nothing.
      await m.command(name, "display-off")
      await sleep(2000)
      result(state() === "on", `a board with no light stays on (${state()})`)
    }
    // 4. restart, then a retained one.
    await m.command(name, "restart")
    await sleep(8000)
    let up = await uptimeMs()
    result(up >= 0 && up < 20000, `restart restarts it (uptime ${up} ms)`)
    await m.until(`schaltli/${clientId}/status`, (v) => v === "online", 30000)
    await sleep(5000)
    await m.command(name, "restart", true)
    await sleep(8000)
    up = await uptimeMs()
    result(up >= 0 && up < 20000, `a retained restart restarts it once (uptime ${up} ms)`)
    await sleep(25000)
    const later = await uptimeMs()
    result(later > up + 15000, `and not again (uptime ${later} ms)`)
    const left = await m.retainedOn(m.commandTopic(name))
    result(left === null, `the retained restart is gone from the broker (${left})`)

    // 5. A rename moves the topics.
    if (hasLight && !ALL) {
      const renamed = `hil-cmd-${Math.random().toString(16).slice(2, 6)}`
      const r = await m.nameSet(clientId, renamed)
      result(r?.ok === true, `renamed to ${renamed}`)
      const old = name
      name = renamed
      // On or off as the timeout left it: a state is there under the new name.
      const now = await m.until(m.stateTopic(name), (v) => v === "on" || v === "off", 15000)
      result(now === "on" || now === "off", `the state under the new name (${now})`)
      await sleep(8000) // the link back after the new hostname
      const oldLeft = await m.retainedOn(m.stateTopic(old))
      result(oldLeft === null, `the old name's state emptied (${oldLeft})`)
      // Lit, then at once a command on the old topic, well inside the timeout.
      await m.command(name, "display-on")
      await stateIs("on", "lit under the new name")
      await m.command(old, "display-off")
      await sleep(2500)
      result(state() === "on", `the old topic is dead (${state()})`)
      await m.command(name, "display-off")
      await stateIs("off", "the new topic works")
      await m.command(name, "display-on")
      await stateIs("on", "and lights it again")
    }
  } finally {
    await m.command(name, "dim 100").catch(() => {})
    await m.command(name, "display-on").catch(() => {})
    const r = await m.nameSet(clientId, "")
    console.log(`  (back to the default: ${JSON.stringify(r)})`)
    if (!(await backOnTheNetwork(DEVICE))) console.log(`  (${DEVICE} not back on the network 30 s after the rename)`)
    await m.end()
  }
  console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed")
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
