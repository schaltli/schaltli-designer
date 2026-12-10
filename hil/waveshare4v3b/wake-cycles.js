// The panel reset at every wake from dark, on the 4.3B and the 7" (#94,
// tasks/panel-reset-plan.md):
//
//  1. /api/debug says the board has a panel reset line and has pulsed it
//     once at boot, without a failure.
//  2. In «Normal» and in «Panel restart», CYCLES display-off/display-on
//     each over MQTT: every wake pulses LCD_RST once more (the count rises
//     by exactly one), none fails, the board answers throughout and never
//     restarts (uptime keeps rising - a panic would reset it).
//  3. «Keep backlight» never drops DISP, so a wake there pulses nothing.
//  The wake mode the board had is put back.
//
// Whether the reset cures #86's colour cycle this cannot show: our own 4.3B
// never had it. It shows the reset does no harm over many cycles.
//
//   node -r ./hil/device-auth.js hil/waveshare4v3b/wake-cycles.js --device 192.168.1.117 --port COM3
//
// Exit 2 when the board cannot be reached or has no panel reset line (the 4").

const { send } = require("../usb-touch")
const { sleep } = require("../device-settings-ui")
const { instanceAt } = require("../device-mqtt")
const { connect, defaultName } = require("../device-name-mqtt")

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const DEVICE = opt("device", "192.168.1.117")
const PORT = opt("port", "COM3")
const CYCLES = Number(opt("cycles", "25"))
const BASE = `http://${DEVICE}`

let failed = 0
const result = (ok, what) => {
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
}

async function debugText() {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(`${BASE}/api/debug`, { signal: AbortSignal.timeout(8000) })
      if (r.ok) return await r.text()
    } catch {}
    await sleep(1000)
  }
  return ""
}

// «panel reset 3, last ok», «panel reset 0, failed 1, last FAILED» or
// «no panel reset line».
async function panelReset() {
  const text = await debugText()
  if (/no panel reset line/.test(text)) return { line: false }
  const m = /panel reset (\d+)(?:, failed (\d+))?, last (\w+)/.exec(text)
  if (!m) return null
  return { line: true, count: Number(m[1]), failed: Number(m[2] || 0), last: m[3] }
}

async function uptimeMs() {
  for (let i = 0; i < 4; i++) {
    const m = /uptime (\d+) ms/.exec(send(PORT, "hil-diag", 5000) || "")
    if (m) return Number(m[1])
    await sleep(1000)
  }
  return -1
}

async function setWakeMode(value) {
  const r = await fetch(`${BASE}/api/device-settings`, {
    method: "POST",
    body: new URLSearchParams({ wakeMode: String(value) }),
    signal: AbortSignal.timeout(8000),
  })
  return r.ok
}

async function wakeModeNow() {
  const r = await fetch(`${BASE}/api/device-settings`, { signal: AbortSignal.timeout(8000) })
  return (await r.json()).wakeMode
}

// deviceui::WakeMode
const NORMAL = 0
const PANEL_RESTART = 1
const KEEP_BACKLIGHT = 2

async function main() {
  const clientId = await instanceAt(DEVICE)
  if (!clientId) {
    console.log(`SKIPPED - no board with its test interface at ${DEVICE} on the broker`)
    process.exit(2)
  }
  const first = await panelReset()
  if (first && first.line === false) {
    console.log(`SKIPPED - ${DEVICE} has no panel reset line`)
    process.exit(2)
  }
  // 1. At boot.
  result(first !== null, `/api/debug reports the panel reset: ${JSON.stringify(first)}`)
  if (!first) process.exit(1)
  result(first.count >= 1 && first.failed === 0 && first.last === "ok", `pulsed at boot, none failed (${first.count}, failed ${first.failed})`)

  const before = await wakeModeNow()
  const m = await connect()
  const name = defaultName(clientId)
  const set = await m.nameSet(clientId, "")
  result(set?.ok === true, `named by its default ${name}`)
  await sleep(1500)
  const stateIs = async (want, ms = 8000) => (await m.until(m.stateTopic(name), (v) => v === want, ms)) === want

  try {
    let up = await uptimeMs()
    // 2. Many cycles in each mode that drops DISP.
    for (const [mode, label] of [
      [NORMAL, "Normal"],
      [PANEL_RESTART, "Panel restart"],
    ]) {
      result(await setWakeMode(mode), `wake mode ${label}`)
      await m.command(name, "display-on")
      await stateIs("on")
      const start = await panelReset()
      let lost = 0
      for (let i = 0; i < CYCLES; i++) {
        await m.command(name, "display-off")
        if (!(await stateIs("off"))) lost++
        await sleep(300)
        await m.command(name, "display-on")
        if (!(await stateIs("on"))) lost++
        await sleep(300)
      }
      const end = await panelReset()
      result(lost === 0, `${label}: ${CYCLES} cycles, every state answered (${lost} missing)`)
      result(end && end.count - start.count === CYCLES, `${label}: one reset per wake (${start.count} -> ${end?.count})`)
      result(end && end.failed === 0 && end.last === "ok", `${label}: none failed (failed ${end?.failed}, last ${end?.last})`)
      const now = await uptimeMs()
      result(now > up, `${label}: no restart (uptime ${up} -> ${now} ms)`)
      up = now
    }

    // 3. Keep backlight: DISP stays up, nothing to reset.
    result(await setWakeMode(KEEP_BACKLIGHT), "wake mode Keep backlight")
    const kb = await panelReset()
    await m.command(name, "display-off")
    await stateIs("off")
    await m.command(name, "display-on")
    await stateIs("on")
    const kb2 = await panelReset()
    result(kb2 && kb2.count === kb.count, `Keep backlight: no reset (${kb.count} -> ${kb2?.count})`)
  } finally {
    await setWakeMode(before)
    await m.command(name, "display-on")
    await m.end?.()
  }
  console.log(failed ? `\n${failed} FAILED` : "\nall passed")
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
