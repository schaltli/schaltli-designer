#!/usr/bin/env node
// A board's clock (docs/2026-12-06-clock.md, tasks/clock-todo.md C2): it
// takes the time from `schaltli/clock`, runs on, and asks on
// `schaltli/clock/get`. Read through its test interface
// (/api/debug?set=clock). Parallel lanes share one broker, so the checks
// that need a known state pin it (clock=pin:..., clock=none) and the broker
// steps only send the same fixed time every lane sends.
//
//   1. pinned to 10:09:30, the board says 10:09:30 or 10:09:31;
//   2. pinned to «no time», it has none;
//   3. unpinned, a `schaltli/clock` message on the broker sets it;
//   4. a payload without an offset is dropped;
//   5. asked to ask (as after a connect), it publishes `schaltli/clock/get`.
//
//   node hil/clock-sync.js --device 192.168.1.114
//
// Needs the HIL broker and a firmware with ClockSync. Exit 0 pass, 1 fail,
// 2 the board is not reachable (skipped, loudly).

const mqtt = require("mqtt")

const BROKER_URL = process.env.HIL_BROKER_URL || "mqtt://localhost:1883"
const FIXED = "2026-12-06T10:09:30+01:00"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function parseArgs(argv) {
  const args = { device: null, android: false }
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--device") args.device = argv[++i]
    else if (argv[i] === "--android") args.android = true
  }
  return args
}

async function get(url, timeoutMs = 10000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
  return { status: res.status, body: await res.text() }
}

async function main() {
  const args = parseArgs(process.argv)
  if (!args.device && !args.android) {
    console.error("usage: node hil/clock-sync.js --device <ip> | --android")
    process.exit(1)
  }
  // The board's /api/debug?set=clock..., or the app's /api/clock?set=...
  let ask
  if (args.android) {
    const phone = require("./android/phone")
    let base
    try {
      base = (await phone.phone(BROKER_URL)).base
    } catch (e) {
      console.warn(`SKIPPED - ${e.message}`)
      process.exit(2)
    }
    ask = (set) => get(`${base}/api/clock?set=${encodeURIComponent(set)}`)
    args.device = "android"
  } else {
    const base = `http://${args.device}`
    try {
      if ((await get(`${base}/api/debug`, 4000)).status !== 200) throw new Error("no answer")
    } catch {
      console.warn(`SKIPPED - ${args.device} not reachable`)
      process.exit(2)
    }
    ask = (set) => get(`${base}/api/debug?set=${encodeURIComponent(set)}`)
  }
  console.log(`\n=== clock (device: ${args.device}) ===`)
  let failures = 0
  const check = (ok, what) => {
    console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
    if (!ok) failures++
  }
  const clock = async (set) => {
    const r = await ask(set)
    try {
      return JSON.parse(r.body)
    } catch {
      return { error: r.body.slice(0, 200) }
    }
  }
  const near = (local) => local === "2026-12-06T10:09:30" || local === "2026-12-06T10:09:31"

  const broker = await mqtt.connectAsync(BROKER_URL, { reconnectPeriod: 0 })
  try {
    const first = await clock("clock")
    if (first.has === undefined) {
      console.warn(`SKIPPED - ${args.device} has no clock (firmware without ClockSync): ${JSON.stringify(first)}`)
      process.exit(2)
    }

    let c = await clock(`clock=pin:${FIXED}`)
    check(c.has === true && near(c.local), `pinned to ${FIXED}: the board says ${c.local}`)

    c = await clock("clock=none")
    check(c.has === false && c.local === undefined, "pinned to no time: it has none")

    c = await clock("clock=unpin")
    const before = c.received
    await broker.publishAsync("schaltli/clock", FIXED, { retain: false })
    await sleep(800)
    c = await clock("clock")
    check(c.received > before && c.has === true && near(c.local), `a message on the broker sets it: ${c.local}, received ${before} -> ${c.received}`)

    const dropped = c.dropped
    await broker.publishAsync("schaltli/clock", "2026-12-06T10:09:30", { retain: false })
    await sleep(800)
    c = await clock("clock")
    check(c.dropped > dropped, `a payload without an offset is dropped (${dropped} -> ${c.dropped})`)

    await broker.subscribeAsync("schaltli/clock/get")
    const asked = new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 5000)
      broker.on("message", (t) => {
        if (t === "schaltli/clock/get") {
          clearTimeout(timer)
          resolve(true)
        }
      })
    })
    const askedBefore = c.asked
    await clock("clock=ask")
    const heard = await asked
    c = await clock("clock")
    check(heard && c.asked > askedBefore, `asked to ask, it publishes schaltli/clock/get (asked ${askedBefore} -> ${c.asked})`)
  } finally {
    await clock("clock=unpin").catch(() => {})
    await broker.endAsync()
  }

  console.log(failures ? `\nFAIL - ${failures} check(s)` : "\nPASS")
  process.exit(failures ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
