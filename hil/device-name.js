// A board's own name (docs/2026-12-02-device-name-and-commands.md, #87):
//
//  1. Back to its default (name/set ""): `schaltli-<mac>` in hello and as the
//     DHCP hostname the station holds (hil-diag over USB - the hard check);
//     the router's DNS name for its address is a soft check (the bench's
//     Fritzbox registers DHCP names, but may keep one it learnt by MAC).
//  2. name/set refuses what breaks the rules, with the board's reasons.
//  3. A good name: name/result ok, hello and hostname follow without a restart.
//  4. Another device online with a name: refused; a board named like an online
//     one says so (/api/debug or hil-diag); once that one is offline the
//     warning goes and its name may be taken (a replacement).
//  5. The name typed on the board's own keyboard (the settings' main page,
//     the name tapped, «Device name»): a bad one refused on the page, a
//     good one taken.
//  6. hello.project there exactly when the board has a project.
//  The default name again at the end.
//
//   node -r ./hil/device-auth.js hil/device-name.js --device 192.168.1.117 --port COM3 [--ring tap|key]
//
// Exit 2 when the board cannot be reached.

const { execSync } = require("child_process")
const { send, hold, tap } = require("./usb-touch")
const { forPort, item, sleep, boardOf } = require("./device-settings-ui")
const { instanceAt } = require("./device-mqtt")
const { connect, defaultName, backOnTheNetwork } = require("./device-name-mqtt")

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const DEVICE = opt("device", "192.168.1.117")
const PORT = opt("port", "COM3")
const BASE = `http://${DEVICE}`

let failed = 0
const result = (ok, what) => {
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
}

// The hostname the board's station holds, from hil-diag (asked again: a
// knob's USB now and then misses a line).
async function hostname() {
  for (let i = 0; i < 4; i++) {
    const m = /hostname ([a-z0-9-]*)/.exec(send(PORT, "hil-diag", 5000) || "")
    if (m) return m[1]
    await sleep(1000)
  }
  return null
}
async function hostnameIs(name, ms) {
  const deadline = Date.now() + ms
  let h = null
  while (Date.now() < deadline) {
    h = await hostname()
    if (h === name) return h
    await sleep(2000)
  }
  return h
}
// The router's DNS name for the board's address, or null.
function dnsName() {
  try {
    const out = execSync(`nslookup ${DEVICE}`, { encoding: "utf8", timeout: 8000, stdio: ["ignore", "pipe", "ignore"] })
    const m = /Name:\s+([^\s.]+)/.exec(out)
    return m ? m[1].toLowerCase() : null
  } catch {
    return null
  }
}
async function softDns(name) {
  for (let i = 0; i < 10; i++) {
    if (dnsName() === name) return console.log(`  ok   the router names ${DEVICE} "${name}"`)
    await sleep(3000)
  }
  console.log(`  WARN the router still names ${DEVICE} "${dnsName()}", not "${name}" (soft check: a router may keep a name it learnt by MAC)`)
}
async function debugText() {
  try {
    return await (await fetch(`${BASE}/api/debug`, { signal: AbortSignal.timeout(8000) })).text()
  } catch {
    return ""
  }
}
// Whether the board says another device online carries its name.
async function saysDuplicate() {
  const text = await debugText()
  return text.includes("another device is named the same") || text.includes('"nameTaken":true') || (send(PORT, "hil-diag", 5000) || "").includes("another device is named the same")
}
async function duplicateIs(want, ms) {
  const deadline = Date.now() + ms
  for (;;) {
    const now = await saysDuplicate()
    if (now === want || Date.now() > deadline) return now
    await sleep(1500)
  }
}

async function main() {
  const clientId = await instanceAt(DEVICE)
  if (!clientId) {
    console.log(`SKIPPED - no board with its test interface at ${DEVICE} on the broker`)
    process.exit(2)
  }
  const board = await boardOf(DEVICE)
  const dflt = defaultName(clientId)
  const m = await connect()
  const rand = Math.random().toString(16).slice(2, 8)
  const peerId = `hil-peer-${rand}`
  const peer = m.peer(peerId)
  console.log(`${clientId} at ${DEVICE}, default name ${dflt}`)
  try {
    // 1. The default.
    let r = await m.nameSet(clientId, "")
    result(r?.ok === true && r.name === dflt, `name/set "" answers ok with the default ${dflt} (${JSON.stringify(r)})`)
    let hello = m.hello(clientId)
    await m.until(`schaltli/${clientId}/hello`, (v) => JSON.parse(v || "{}").name === dflt, 10000)
    hello = m.hello(clientId)
    result(hello?.name === dflt, `hello.name is the default (${hello?.name})`)
    let h = await hostnameIs(dflt, 30000)
    result(h === dflt, `the station's hostname is the default (${h})`)
    await softDns(dflt)
    // The channels the radio searches: 1 to 13. With no country set it
    // searched 1 to 11, and a router on 13 (the van's) never showed in the
    // WiFi list (2026-12-07). A firmware from before says nothing: a warning.
    const channels = /channels (\d+)-(\d+)/.exec(send(PORT, "hil-diag", 5000) || "")
    if (!channels) console.log("  WARN hil-diag names no channels - a firmware before fw-2026.12.07.3?")
    else result(channels[1] === "1" && channels[2] === "13", `the radio searches channels 1 to 13 (${channels[1]}-${channels[2]})`)

    // 2. Refusals, with the board's own reasons.
    for (const [bad, reason] of [
      ["Bad Name", "Only a-z, 0-9 and -"],
      ["a".repeat(32), "At most 31 characters"],
      ["all", '"all" is reserved'],
      ["-x", "Not at the start or end: -"],
    ]) {
      r = await m.nameSet(clientId, bad)
      result(r?.ok === false && r.error === reason, `"${bad.length > 12 ? bad.slice(0, 8) + "…" : bad}" refused: ${r?.error}`)
    }

    // 3. A good name, no restart.
    const before = /uptime (\d+) ms/.exec(send(PORT, "hil-diag", 5000) || "")
    const good = `hil-${rand}`
    r = await m.nameSet(clientId, good)
    result(r?.ok === true && r.name === good, `"${good}" taken (${JSON.stringify(r)})`)
    await m.until(`schaltli/${clientId}/hello`, (v) => JSON.parse(v || "{}").name === good, 10000)
    result(m.hello(clientId)?.name === good, `hello.name follows (${m.hello(clientId)?.name})`)
    h = await hostnameIs(good, 30000)
    result(h === good, `the hostname follows (${h})`)
    const after = /uptime (\d+) ms/.exec(send(PORT, "hil-diag", 5000) || "")
    if (before && after) result(Number(after[1]) > Number(before[1]), "without a restart")
    await softDns(good)

    // 4. Another device online.
    const peerName = `hil-peer-${rand}`
    peer.announce(peerName, true)
    await sleep(1500)
    r = await m.nameSet(clientId, peerName)
    result(r?.ok === false && r.error === "Another device is named the same", `an online device's name refused: ${r?.error}`)
    peer.announce(good, true)
    result((await duplicateIs(true, 15000)) === true, "the board says another online device carries its name")
    peer.announce(good, false)
    result((await duplicateIs(false, 15000)) === false, "the warning goes once that device is offline")
    peer.announce(peerName, false)
    await sleep(1500)
    r = await m.nameSet(clientId, peerName)
    result(r?.ok === true, `an offline device's name taken - a replacement (${JSON.stringify(r)})`)
    await peer.clear()

    // 5. Typed on the board.
    const { ui, until, tapItem, type, clearLine, wake } = forPort(PORT)
    // Lit first: a tap on a dark display only wakes it.
    await wake()
    let page = ui()
    if (page?.page === "none") {
      tap(PORT, ...board.empty)
      await sleep(800)
      hold(PORT, ...board.empty, board.holdMs)
      page = await until((p) => p.page === "main" || p.page === "pin", board.holdMs + 6000)
      await sleep(1500)
    }
    if (page?.page !== "main") {
      result(false, `the settings' main page opens (${page?.page}) - the board has a project with its own way in, or a PIN`)
    } else {
      await wake()
      page = ui() ?? page
      const nameItem = page.items.find((i) => i.action === "edit-name")
      result(!!nameItem && nameItem.detail === peerName, `«${nameItem?.label}» on the main page shows the name (${nameItem?.detail})`)
      await tapItem(page, nameItem.label)
      page = await until((p) => p.page === "name", 5000)
      result(page?.page === "name" && !!item(page, "Device name"), "tapped, it opens «Device name»")
      await clearLine()
      await type("-x")
      await tapItem(ui(), "OK")
      page = await until((p) => !!item(p, "Not at the start or end: -"), 5000)
      result(page?.page === "name" && !!item(page, "Not at the start or end: -"), "a bad name stays on the page with its reason")
      await clearLine()
      const typed = `hil-typed-${rand.slice(0, 3)}`
      await type(typed)
      await tapItem(ui(), "OK")
      page = await until((p) => p.page === "main", 8000)
      result(page?.page === "main", "a good one goes back to the main page")
      await m.until(`schaltli/${clientId}/hello`, (v) => JSON.parse(v || "{}").name === typed, 15000)
      result(m.hello(clientId)?.name === typed, `and is the board's name (${m.hello(clientId)?.name})`)      // Back to the project, where there is one.
      const close = item(ui(), "Close")
      if (close) await tapItem(ui(), "Close")
    }

    // 6. The project in hello.
    let screens = []
    try {
      screens = (await (await fetch(`${BASE}/api/device-settings`, { signal: AbortSignal.timeout(8000) })).json()).screens || []
    } catch {}
    hello = m.hello(clientId)
    result(
      screens.length > 0 ? typeof hello?.project?.name === "string" && hello.project.name.length > 0 : hello?.project === undefined,
      `hello.project ${screens.length > 0 ? `names the project (${JSON.stringify(hello?.project)})` : "left out with no project"}`,
    )
  } finally {
    const r = await m.nameSet(clientId, "")
    console.log(`  (back to the default: ${JSON.stringify(r)})`)
    if (!(await backOnTheNetwork(DEVICE))) console.log(`  (${DEVICE} not back on the network 30 s after the rename)`)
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
