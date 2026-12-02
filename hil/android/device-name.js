// The app's own name and the commands to it (docs/2026-12-02-device-name-
// and-commands.md, #87 and #88), what hil/device-name.js and
// hil/device-commands.js check on a board:
//
//  1. hello: `name` (its default, the app's client id), `model`, `project`.
//  2. name/set: refusals with the boards' reasons, an online device's name
//     refused, an offline one's taken, a good one taken and announced.
//  3. The settings' main page: «Device name» with the name, in the alarm
//     tone while another device online carries it; its page refuses a bad
//     name and takes a good one (typed through /api/type).
//  4. Commands: display-off / display-on / dim (the window's brightness) /
//     the retained state (.../all: hil/device-commands.js --all, after
//     the lanes, reaches the app too); a retained command does nothing; restart
//     restarts the app; a rename moves the topics.
//  The default name and full brightness again at the end.
//
//   node -r ./hil/device-auth.js hil/android/device-name.js
//
// Exit 2 when no phone has its test interface on.

const phone = require("./phone")
const { connect, defaultName, sleep } = require("../device-name-mqtt")

let failed = 0
const result = (ok, what) => {
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
}
const settings = async () => (await phone.debug()).settings || {}
const item = (s, label) => (s.items || []).find((i) => i.label === label)
async function tapItem(label) {
  let s = await settings()
  for (let i = 0; i < 25 && !item(s, label); i++) {
    await sleep(200)
    s = await settings()
  }
  const it = item(s, label)
  if (!it) throw new Error(`no «${label}» on the ${s.page} page (${(s.items || []).map((i) => i.label).join(", ")})`)
  await phone.tap(it.x + it.w / 2, it.y + it.h / 2)
  await sleep(400)
}
async function untilSettings(test, ms = 10000) {
  const deadline = Date.now() + ms
  let s
  do {
    s = await settings().catch(() => ({}))
    if (test(s)) return s
    await sleep(300)
  } while (Date.now() < deadline)
  return s
}
const type = (text) => phone.request("/api/type", { method: "POST", form: { text, clear: 1 } })

async function main() {
  let id
  try {
    id = (await phone.phone()).deviceId
  } catch (err) {
    console.warn(`SKIPPED - ${err.message}`)
    process.exit(2)
  }
  const m = await connect()
  const rand = Math.random().toString(16).slice(2, 8)
  const peer = m.peer(`hil-peer-${rand}`)
  const dflt = defaultName(id)
  let name = dflt
  const state = () => m.last.get(m.stateTopic(name))
  const stateIs = async (want, what, ms = 8000) => {
    const got = await m.until(m.stateTopic(name), (v) => v === want, ms)
    result(got === want, `${what}: state "${got}"`)
  }
  console.log(`phone ${id}, default name ${dflt}`)
  if (process.argv.includes("--all")) {
    // Only .../all, after the lanes (test-all's finale): it reaches every
    // device on the broker.
    try {
      await m.nameSet(id, "")
      await m.client.publishAsync("schaltli/cmnd/device/all", "display-off", { qos: 1 })
      await stateIs("off", "display-off to all")
      await m.client.publishAsync("schaltli/cmnd/device/all", "display-on", { qos: 1 })
      await stateIs("on", "display-on to all")
      const before = m.last.get(`schaltli/${id}/status`)
      await m.client.publishAsync("schaltli/cmnd/device/all", "restart", { qos: 1 })
      await sleep(6000)
      result(m.last.get(`schaltli/${id}/status`) === "online" && before === "online", "restart to all does nothing")
    } finally {
      await m.end()
    }
    console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed")
    process.exit(failed ? 1 : 0)
  }
  try {
    // 1. hello.
    let r = await m.nameSet(id, "")
    result(r?.ok === true && r.name === dflt, `name/set "" answers ok with the default (${JSON.stringify(r)})`)
    await m.until(`schaltli/${id}/hello`, (v) => JSON.parse(v || "{}").name === dflt, 10000)
    const hello = m.hello(id)
    result(hello?.name === dflt, `hello.name is the default (${hello?.name})`)
    result(typeof hello?.model === "string" && hello.model.length > 0, `hello.model is the phone's (${hello?.model})`)
    result(hello?.project === undefined || typeof hello.project.name === "string", `hello.project (${JSON.stringify(hello?.project)})`)

    // 2. name/set.
    for (const [bad, reason] of [
      ["Bad Name", "Only a-z, 0-9 and -"],
      ["a".repeat(32), "At most 31 characters"],
      ["all", '"all" is reserved'],
    ]) {
      r = await m.nameSet(id, bad)
      result(r?.ok === false && r.error === reason, `"${bad.slice(0, 10)}" refused: ${r?.error}`)
    }
    peer.announce(`hil-peer-${rand}`, true)
    await sleep(1500)
    r = await m.nameSet(id, `hil-peer-${rand}`)
    result(r?.ok === false && r.error === "Another device is named the same", `an online device's name refused: ${r?.error}`)
    peer.announce(`hil-peer-${rand}`, false)
    await sleep(1500)
    r = await m.nameSet(id, `hil-peer-${rand}`)
    result(r?.ok === true, `an offline device's name taken (${JSON.stringify(r)})`)
    name = `hil-peer-${rand}`
    await m.until(`schaltli/${id}/hello`, (v) => JSON.parse(v || "{}").name === name, 10000)
    result(m.hello(id)?.name === name, `announced (${m.hello(id)?.name})`)

    // 3. The settings' main page and the name's page.
    const d = await phone.debug()
    await phone.swipe(20, 20, 20, 20, 6500)
    let s = await untilSettings((x) => x.page === "main" || x.page === "pin", 8000)
    if (s.page !== "main") {
      console.log(`  SKIP the settings did not open by the hold (${s.page}) - the project has its own way in or a PIN`)
    } else {
      let entry = item(s, "Device name")
      result(entry?.detail === name && entry.tone === "muted", `«Device name» shows ${entry?.detail} (${entry?.tone})`)
      peer.announce(name, true)
      s = await untilSettings((x) => item(x, "Device name")?.tone === "alarm", 8000)
      entry = item(s, "Device name")
      result(entry?.tone === "alarm" && entry.detail.includes("Another device is named the same"), `in the alarm tone while another online carries it (${entry?.detail})`)
      peer.announce(name, false)
      await tapItem("Device name")
      s = await untilSettings((x) => x.page === "name")
      result(s.page === "name", "tapped, its page opens")
      await tapItem("Name")
      await type("-x")
      await tapItem("Save")
      s = await untilSettings((x) => !!item(x, "message"))
      result(item(s, "message")?.detail === "Not at the start or end: -", `a bad name refused (${item(s, "message")?.detail})`)
      const typed = `hil-typed-${rand.slice(0, 3)}`
      await tapItem("Name")
      await type(typed)
      await tapItem("Save")
      s = await untilSettings((x) => x.page === "main")
      result(s.page === "main", "a good one goes back to the main page")
      name = typed
      await m.until(`schaltli/${id}/hello`, (v) => JSON.parse(v || "{}").name === typed, 10000)
      result(m.hello(id)?.name === typed, `and is announced (${m.hello(id)?.name})`)
      await tapItem("Close").catch(() => {})
    }
    await peer.clear()

    // 4. Commands.
    await m.command(name, "display-on")
    await stateIs("on", "display-on")
    await m.command(name, "display-off")
    await stateIs("off", "display-off")
    result((await phone.debug()).screenBrightness === 0, "the window's brightness is off")
    await m.command(name, "dim 30")
    await stateIs("off", "dim 30 while dark stays dark")
    await m.command(name, "display-on")
    await stateIs("dim 30", "lit at the kept level")
    const b = (await phone.debug()).screenBrightness
    result(Math.abs(b - 0.3) < 0.01, `the window's brightness is 0.3 (${b})`)
    await m.command(name, "dim 0")
    await stateIs("off", "dim 0 is off")
    await m.command(name, "display-on")
    await stateIs("dim 30", "display-on, at the level")
    await m.command(name, "dim 100")
    await stateIs("on", "dim 100 is full")
    result((await phone.debug()).screenBrightness === -1, "the window's brightness is the system's again")
    // A rename moves the topics.
    const old = name
    r = await m.nameSet(id, `hil-cmd-${rand.slice(0, 4)}`)
    name = r?.name ?? name
    result(r?.ok === true, `renamed to ${name}`)
    await m.until(m.stateTopic(name), (v) => v === "on", 10000)
    result(state() === "on", `the state under the new name (${state()})`)
    result((await m.retainedOn(m.stateTopic(old))) === null, "the old name's state emptied")
    await m.command(old, "display-off")
    await sleep(2500)
    result(state() === "on", `the old topic is dead (${state()})`)

    // restart: the app goes and comes back - with a retained display-off
    // lying on the broker, which it must not obey when it subscribes again
    // (it reads the retain flag). Sent while subscribed it arrives live, as
    // MQTT has it, and runs once.
    await m.command(name, "display-off", true)
    await stateIs("off", "a retained display-off sent live runs once")
    await m.command(name, "display-on")
    await stateIs("on", "lit again")
    let wentOffline = false
    const onStatus = (t, p) => {
      if (t === `schaltli/${id}/status` && p.toString() === "offline") wentOffline = true
    }
    m.client.on("message", onStatus)
    await m.command(name, "restart")
    await sleep(3000)
    const back = await m.until(`schaltli/${id}/status`, (v) => v === "online", 40000)
    m.client.removeListener("message", onStatus)
    result(wentOffline && back === "online", `restart restarts the app (offline, then ${back})`)
    await sleep(6000)
    result(state() === "on", `back, the retained display-off was not obeyed (${state()})`)
    await m.client.publishAsync(m.commandTopic(name), "", { retain: true })
  } finally {
    await m.command(name, "dim 100").catch(() => {})
    await m.command(name, "display-on").catch(() => {})
    await sleep(2000)
    const r = await m.nameSet(id, "")
    console.log(`  (back to the default: ${JSON.stringify(r)})`)
    await peer.clear().catch(() => {})
    await m.end()
  }
  console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed")
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
