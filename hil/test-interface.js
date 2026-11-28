// Switches the test interface of the bench's boards on or off over USB
// (schaltli-firmware TestInterfaceSwitch.h; docs/device-contract.md §6, #70).
//
// Since 2026-10-14 the test interface is off from the factory and, once on,
// wants a password. Since 2026-11-27 it goes on over USB only (the setup
// portal's switch went, docs/2026-11-18-device-settings.md decision 15);
// the bench's boards hang on USB anyway, so this sends it over the serial port:
//
//   node hil/test-interface.js on  [--port COM5 ...]   hil-on <HIL_PASSWORD>, then a restart
//   node hil/test-interface.js off [--port COM5 ...]   hil-off, then a restart
//   node hil/test-interface.js status [--port ...]     hil?
//   node hil/test-interface.js reset --port COM4         a hard reset, the reset button's
//   node hil/test-interface.js check --device <ip[:port]> 401 without the password
//                                                     and with a wrong one, 200 with it
//   node hil/test-interface.js usb-only --device <ip> --port COM3
//        on over USB only (designer docs/2026-11-18-device-settings.md
//        decision 15): on over USB, no switch over the network, the red
//        «Test interface on» on the settings' main page switches it off, on
//        again over USB. --hold x,y (--hold-ms, 11000 on the PaperS3): where a hold opens the settings over a
//        project (default 700,400, outside the 4.3B's smoke project).
//
// Without --port: every board of this bench (hil/README.md: 4.3B COM3,
// PaperS3 COM5, the 4" COM10 - in the USB port the knob had until
// 2026-10-30; the knob is reached with --port COM4 where it is plugged in). The password is HIL_PASSWORD (hil/device-auth.js), and
// `on` writes a new one into .env.local when there is none yet.
//
// Through PlatformIO's own Python and its pyserial, with DTR and RTS held
// low while the port opens: on the S3's own USB those lines are a reset.

const { execFileSync } = require("child_process")
const crypto = require("crypto")
const fs = require("fs")
const os = require("os")
const path = require("path")

const BENCH = { COM3: "4.3B", COM5: "PaperS3", COM10: "4\"" }
const ENV_FILE = path.join(__dirname, "..", ".env.local")

function python() {
  const candidates = [
    path.join(os.homedir(), ".platformio", "penv", "Scripts", "python.exe"),
    path.join(os.homedir(), ".platformio", "penv", "bin", "python"),
  ]
  const found = candidates.find((p) => fs.existsSync(p))
  if (!found) throw new Error("PlatformIO's Python was not found (~/.platformio/penv) - it brings pyserial")
  return found
}

function ensurePassword() {
  const { HIL_PASSWORD } = require("./device-auth")
  if (HIL_PASSWORD) return HIL_PASSWORD
  const fresh = crypto.randomBytes(9).toString("base64url")
  const env = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, "utf8") : ""
  fs.writeFileSync(ENV_FILE, `${env}${env.endsWith("\n") || env === "" ? "" : "\n"}HIL_PASSWORD=${fresh}\n`)
  console.log(`a new HIL_PASSWORD is in .env.local`)
  return fresh
}

// Sends one line and returns what the board says back within `ms`.
function send(port, line, ms = 4000) {
  const script = `
import serial, sys, time
s = serial.Serial()
s.port = sys.argv[1]
s.baudrate = 115200
s.timeout = 0.2
s.dtr = False
s.rts = False
s.open()
time.sleep(0.3)
s.reset_input_buffer()
s.write((sys.argv[2] + "\\n").encode())
s.flush()
end = time.time() + float(sys.argv[3])
out = b""
while time.time() < end:
    out += s.read(256)
    if b"[hil]" in out and b"\\n" in out.split(b"[hil]", 1)[1]:
        break
s.close()
sys.stdout.write(out.decode("utf-8", "replace"))
`
  try {
    return execFileSync(python(), ["-c", script, port, line, String(ms / 1000)], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  } catch (e) {
    // No such port: no answer, as from a board that does not answer (see usb-touch.js).
    if (/could not open port .*FileNotFoundError/.test(String(e.stderr ?? ""))) return ""
    throw e
  }
}

// One GET over a bare socket, so nothing adds a header on the way
// (hil/device-auth.js would): the status code, or null when nothing answers.
function rawStatus(host, path, authorization) {
  const net = require("net")
  return new Promise((resolve) => {
    const [name, port] = host.split(":")
    const socket = net.connect({ host: name, port: Number(port) || 80 })
    let data = ""
    // What arrived counts even when the connection ends hard: the PaperS3
    // answers a refused request and resets the socket at once.
    const done = (v) => {
      socket.destroy()
      const m = /^HTTP\/1\.\d (\d{3})/.exec(data)
      resolve(v ?? (m ? Number(m[1]) : null))
    }
    socket.setTimeout(8000, () => done(null))
    socket.on("error", () => done(null))
    socket.on("connect", () => {
      const lines = [`GET ${path} HTTP/1.1`, `Host: ${host}`, ...(authorization ? [`Authorization: ${authorization}`] : []), "Connection: close"]
      socket.write(lines.join("\r\n") + "\r\n\r\n")
    })
    socket.on("data", (d) => {
      data += d.toString("latin1")
      const m = /^HTTP\/1\.\d (\d{3})/.exec(data)
      if (m) done(Number(m[1]))
    })
    socket.on("end", () => done(null))
  })
}

async function check(device) {
  const { HIL_PASSWORD } = require("./device-auth")
  const results = [
    ["no password: refused", await rawStatus(device, "/api/debug", null), 401],
    ["a wrong password: refused", await rawStatus(device, "/api/debug", "Bearer not-the-password"), 401],
    ["a wrong ?pw=: refused", await rawStatus(device, "/api/debug?pw=not-the-password", null), 401],
    ["the password: answered", await rawStatus(device, "/api/debug", `Bearer ${HIL_PASSWORD}`), 200],
  ]
  let failed = 0
  for (const [what, got, want] of results) {
    if (got !== want) failed++
    console.log(`  ${got === want ? "PASS" : "FAIL"} ${what} - ${got ?? "no answer"}`)
  }
  if (results[3][1] === null) process.exit(2)
  console.log(failed ? `FAIL - ${device}'s test interface` : `PASS - ${device}'s test interface wants its password`)
  process.exit(failed ? 1 : 0)
}

// Waits until the test interface answers with the password (true) or, with
// `answering` false, until nothing answers on its port.
async function waitAnswer(device, answering, ms) {
  const { HIL_PASSWORD } = require("./device-auth")
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    const got = await rawStatus(device, "/api/debug", `Bearer ${HIL_PASSWORD}`)
    if (answering ? got === 200 : got === null) return true
    await new Promise((r) => setTimeout(r, 2000))
  }
  return false
}

async function usbOnly(device, port, holdAt, holdMs = 6000) {
  const { HIL_PASSWORD } = require("./device-auth")
  const { tap, hold } = require("./usb-touch")
  const { forPort, item, sleep } = require("./device-settings-ui")
  const { ui, until, tapItem } = forPort(port)
  let failed = 0
  const result = (ok, what) => {
    if (!ok) failed++
    console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
  }
  // The settings' main page: open by themselves with no project, by the
  // hold over one (a tap first - a contact on a dark display only wakes it).
  const mainPage = async () => {
    let page = await until((p) => p.page !== undefined, 8000)
    if (page?.page === "none") {
      tap(port, ...holdAt)
      await sleep(800)
      const held = Date.now()
      hold(port, ...holdAt, holdMs)
      page = await until((p) => p.page === "main", holdMs + 9000)
      // Until the finger is up: a tap while it is held continues its contact.
      const left = holdMs + 600 - (Date.now() - held)
      if (left > 0) await sleep(left)
    }
    page = await until((p) => p.page === "main", holdMs + 9000)
    if (page?.page !== "main") {
      // On another settings page: back to the main one.
      if (item(page, "Back")) await tapItem(page, "Back")
      page = await until((p) => p.page === "main", 6000)
    }
    return page
  }

  // 1. On over USB
  const on = send(port, `hil-on ${ensurePassword()}`)
  if (!/test interface on/.test(on)) {
    console.warn(`SKIPPED - no answer to hil-on on ${port}: ${on.trim().slice(0, 80)}`)
    process.exit(2)
  }
  if (!(await waitAnswer(device, true, 90000))) {
    console.warn(`SKIPPED - ${device} did not come back on its network after hil-on`)
    process.exit(2)
  }
  result(true, `on over USB: ${device} answers with its password`)

  // 2. No switch over the network: the route is gone, with the password too
  for (const [method, path] of [["GET", "/api/test-interface"], ["POST", "/api/test-interface?on=1&password=over-the-network"]]) {
    const r = await fetch(`http://${device}${path}`, { method, headers: { Authorization: `Bearer ${HIL_PASSWORD}` }, signal: AbortSignal.timeout(8000) })
    result(r.status === 404, `${method} /api/test-interface over the network: ${r.status} (no such route)`)
  }

  // 3. The red line on the main page, a tap switches it off
  let page = await mainPage()
  const line = item(page, "Test interface on")
  result(line?.tone === "alarm", `the main page shows «Test interface on» in red${line ? "" : " - it does not"}`)
  if (line) {
    await tapItem(page, "Test interface on", 500)
    result(await waitAnswer(device, false, 30000), "a tap on it: nothing answers on the port any more")
    // Asked until it answers: the restart may still be under way, and an
    // answer sent while the USB port comes back is lost.
    let said = ""
    for (let i = 0; i < 8 && !/test interface (on|off)/.test(said); i++) {
      await sleep(3000)
      said = send(port, "hil?")
    }
    const answer = said.split(/\r?\n/).find((l) => l.includes("[hil]")) ?? said.trim().slice(0, 60)
    result(/test interface off/.test(said), `the board says off (hil?): «${answer}»`)
    page = await mainPage()
    result(page?.page === "main" && !item(page, "Test interface on"), "the red line is gone from the main page")
  }

  // 4. On again over USB, as the bench needs it
  send(port, `hil-on ${ensurePassword()}`)
  result(await waitAnswer(device, true, 90000), "on again over USB")
  page = await until((p) => p.page !== undefined, 8000)
  if (page?.page === "main") result(!!item(page, "Test interface on"), "the red line is back")
  // Back to the project where there is one: settings left open stay open
  // over the next deploy (F7), and the next step's screens would be them -
  // the 4"'s conformance compared eight of its first cases with the main
  // page (2026-11-28).
  if (page?.page === "main" && item(page, "Close")) {
    await tapItem(page, "Close", 1500)
    page = await until((p) => p.page === "none", 8000)
    result(page?.page === "none", `«Close»: the project again, «${page?.page}»`)
  }
  console.log(failed ? `FAIL - ${device}: the test interface is not on over USB only` : `PASS - ${device}: the test interface goes on over USB only, off from the main page`)
  process.exit(failed ? 1 : 0)
}

function main() {
  const args = process.argv.slice(2)
  const what = args[0]
  if (what === "usb-only") {
    const at = (name, fallback) => {
      const i = args.indexOf(`--${name}`)
      return i >= 0 && args[i + 1] ? args[i + 1] : fallback
    }
    const holdAt = at("hold", "700,400").split(",").map(Number)
    return usbOnly(at("device", "192.168.1.117"), at("port", "COM3"), holdAt, Number(at("hold-ms", "6000"))).catch((e) => {
      console.error(`FAIL - ${e.message}`)
      process.exit(1)
    })
  }
  if (what === "reset") {
    // Through esptool, as hil/README.md's PaperS3 note does it by hand.
    const i = args.indexOf("--port")
    const port = args[i + 1] || "COM4"
    const esptool = fs.readdirSync(path.join(os.homedir(), ".platformio", "packages"))
      .filter((d) => d.startsWith("tool-esptoolpy"))
      .map((d) => path.join(os.homedir(), ".platformio", "packages", d, "esptool.py"))
      .find((f) => fs.existsSync(f))
    if (!esptool) throw new Error("PlatformIO's esptool was not found")
    try {
      execFileSync(python(), [esptool, "--port", port, "--after", "hard_reset", "read_mac"], { encoding: "utf8", stdio: "pipe" })
    } catch (e) {
      // Reset, but the 4" leaves the USB as it restarts and pySerial on
      // Windows reports that as «Cannot configure port» (2026-11-28).
      if (!/Hard resetting/i.test(`${e.stdout ?? ""}${e.stderr ?? ""}`)) throw e
    }
    console.log(`ok   ${BENCH[port] ?? "board"} on ${port}: reset`)
    process.exit(0)
  }
  if (what === "check") {
    const i = args.indexOf("--device")
    return check(args[i + 1])
  }
  if (!["on", "off", "status"].includes(what)) {
    console.log("usage: node hil/test-interface.js on|off|status [--port COMx ...] | check --device <ip>")
    process.exit(1)
  }
  const ports = []
  for (let i = 1; i < args.length; i++) if (args[i] === "--port") ports.push(args[++i])
  const targets = ports.length ? ports : Object.keys(BENCH)
  const line = what === "on" ? `hil-on ${ensurePassword()}` : what === "off" ? "hil-off" : "hil?"
  let failed = 0
  for (const port of targets) {
    const label = `${BENCH[port] ?? "board"} on ${port}`
    try {
      const answer = send(port, line)
      const said = (answer.match(/\[hil\][^\r\n]*/) || [])[0]
      if (!said) {
        failed++
        console.log(`FAIL ${label}: no answer - is its firmware from fw-2026.10.14.2 or later?`)
      } else {
        console.log(`${said.includes("refused") ? "FAIL" : "ok  "} ${label}: ${said}`)
        if (said.includes("refused")) failed++
      }
    } catch (err) {
      failed++
      console.log(`FAIL ${label}: ${err.message.split("\n")[0]}`)
    }
  }
  process.exit(failed ? 1 : 0)
}

main()
