// Touch over USB (schaltli-firmware TestInterfaceSwitch.h; designer
// docs/2026-11-18-device-settings.md, tasks/device-settings-todo.md F2):
// a finger on a board through its serial port, with no network and no
// password. How HIL drives a first setup, before the board knows a WiFi.
//
//   node hil/usb-touch.js tap 120 200 [--port COM3]
//   node hil/usb-touch.js hold 120 200 1500 [--port COM3]
//   node hil/usb-touch.js touch 100 100 300 200 500 300 [--port COM3]   up to five fingers, held
//   node hil/usb-touch.js release [--port COM3]
//   node -r ./hil/device-auth.js hil/usb-touch.js check --port COM3 --device 192.168.1.117
//
// `check` taps one point over USB and one through /api/touch and reads the
// board's serial log after each: both must come down and up where they were
// sent. Then five fingers held past the injection window, and a release. It
// needs the board's test interface on, only for the /api/touch half.
//
// Without --port: COM3, the 4.3B (hil/README.md). Through PlatformIO's own
// Python and its pyserial, DTR and RTS held low while the port opens: on the
// S3's own USB those lines are a reset.

const { execFileSync } = require("child_process")
const fs = require("fs")
const os = require("os")
const path = require("path")

function python() {
  const candidates = [
    path.join(os.homedir(), ".platformio", "penv", "Scripts", "python.exe"),
    path.join(os.homedir(), ".platformio", "penv", "bin", "python"),
  ]
  const found = candidates.find((p) => fs.existsSync(p))
  if (!found) throw new Error("PlatformIO's Python was not found (~/.platformio/penv) - it brings pyserial")
  return found
}

// Sends one line, returns the board's «[hil] …» answer (or what came, if none).
// With `expect`, the answer is the one to this line, «[hil] <expect>», and an
// earlier line's answer that comes late is passed over (tap, hold, touch and
// release say what they expect; hil-on or hil-snap-rows answer with other
// words, so no word is guessed from the line). Why: a board now
// and then answers only after the 4 s wait, so the line went out twice and
// the first answer arrived during the next command - the 4.3B's «Test
// wake-up» tap read a «[hil] diag» and the Display HIL failed on it
// (2026-12-11; the knob does the same on USB).
function send(port, line, ms = 3000, expect = null) {
  const marker = expect ? `[hil] ${expect}` : "[hil]"
  const script = `
import serial, sys, time
s = serial.Serial()
s.port = sys.argv[1]
s.baudrate = 115200
s.timeout = 0.1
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
    mark = sys.argv[4].encode()
    if mark in out and b"\\n" in out.split(mark, 1)[1]:
        break
s.close()
sys.stdout.buffer.write(out)  # the bytes as they came: a str through a cp1252 console turned «ü» into U+FFFD
`
  const once = () => {
    try {
      return execFileSync(python(), ["-c", script, port, line, String(ms / 1000), marker], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    } catch (e) {
      // No such port - the board is not on USB: no answer, so a script
      // skips as for a board that does not answer, instead of failing on a
      // traceback (the 4.3B unplugged, 2026-11-28).
      if (/could not open port .*FileNotFoundError/.test(String(e.stderr ?? ""))) return ""
      throw e
    }
  }
  let out = once()
  // Not one byte back, not even a log line: taken as the line not having
  // reached the board (the knob, now and then right after a POST to
  // /api/device-settings, 2026-11-28 - the next line went through, no
  // restart). Once more; a board that answers anything at all is never sent
  // a line twice.
  if (out === "") out = once()
  const lines = out.split(/\r?\n/)
  const answer = lines.find((l) => l.includes(marker)) ?? lines.find((l) => l.includes("[hil]"))
  return answer ? answer.slice(answer.indexOf("[hil]")).trim() : out.trim()
}

function expectAnswer(answer, word) {
  if (!answer.startsWith(`[hil] ${word}`)) throw new Error(`the board answered «${answer || "nothing"}»`)
  return answer
}

const tap = (port, x, y) => expectAnswer(send(port, `hil-tap ${Math.round(x)} ${Math.round(y)}`, 3000, "tap"), "tap")
const hold = (port, x, y, ms) => expectAnswer(send(port, `hil-hold ${Math.round(x)} ${Math.round(y)} ${Math.round(ms)}`, 3000, "hold"), "hold")
const touch = (port, points) =>
  expectAnswer(send(port, `hil-touch ${points.map(([x, y]) => `${Math.round(x)} ${Math.round(y)}`).join(" ")}`, 3000, "touch"), "touch")
const release = (port) => expectAnswer(send(port, "hil-release", 3000, "released"), "released")

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Listens on the port for `ms`, after writing `line` if one is given; what
// the board logged meanwhile. Runs beside a request made through the network.
function listen(port, ms, line = "") {
  const { spawn } = require("child_process")
  const script = `
import serial, sys, time
s = serial.Serial()
s.port = sys.argv[1]
s.baudrate = 115200
s.timeout = 0.1
s.dtr = False
s.rts = False
s.open()
s.reset_input_buffer()
if sys.argv[3]:
    s.write((sys.argv[3] + "\\n").encode())
    s.flush()
end = time.time() + float(sys.argv[2])
out = b""
while time.time() < end:
    out += s.read(1024)
s.close()
sys.stdout.buffer.write(out)  # the bytes as they came: a str through a cp1252 console turned «ü» into U+FFFD
`
  return new Promise((resolve, reject) => {
    const child = spawn(python(), ["-c", script, port, String(ms / 1000), line])
    let out = ""
    child.stdout.on("data", (d) => (out += d))
    child.on("error", reject)
    child.on("close", () => resolve(out))
  })
}

// Whether the log holds a contact down and up at (x, y).
const landed = (log, x, y) => log.includes(`[touch] down ${x},${y}`) && log.includes(`[touch] up ${x},${y}`)

async function check(port, device) {
  let failed = 0
  const result = (ok, what) => {
    if (!ok) failed++
    console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
  }
  // A first tap only wakes a dark display; this one is for that.
  send(port, "hil-tap 5 5")
  await sleep(800)

  // The board logs where every contact starts and ends (rgbpanel main.cpp,
  // «[touch] down/up»), whichever way it came: the same line for both.
  const usb = [101, 203]
  const usbLog = await listen(port, 1500, `hil-tap ${usb[0]} ${usb[1]}`)
  result(landed(usbLog, ...usb), `a tap over USB: down and up at ${usb.join(",")}`)

  const http = [157, 241]
  const httpLog = listen(port, 2500)
  await sleep(500)
  for (const down of [1, 0]) {
    const r = await fetch(`http://${device}/api/touch?x=${http[0]}&y=${http[1]}&down=${down}`, { method: "POST", signal: AbortSignal.timeout(5000) })
    if (!r.ok) throw new Error(`/api/touch answered ${r.status} - is the test interface on? node hil/test-interface.js on`)
    await sleep(150)
  }
  result(landed(await httpLog, ...http), `a tap through /api/touch: down and up at ${http.join(",")}, the same lines`)

  // Five fingers, held past the board's injection window, then released.
  const five = [[100, 100], [200, 120], [300, 140], [400, 160], [500, 180]]
  const heldLog = await listen(port, 3000, `hil-touch ${five.flat().join(" ")}`)
  const stillDown = !/\[touch\] up/.test(heldLog)
  result(heldLog.includes("[hil] touch 5 finger(s)") && heldLog.includes("[touch] down 100,100") && stillDown, "five fingers held 3 s: down, and not up")
  const releaseLog = await listen(port, 1000, "hil-release")
  result(releaseLog.includes("[touch] up 100,100"), "hil-release lifts them")

  // A malformed line is refused, saying how it goes.
  const refused = send(port, "hil-tap 12")
  result(refused.startsWith("[hil] refused: hil-tap x y"), `a tap without its y is refused: «${refused}»`)

  console.log(failed ? `FAIL - touch over USB on ${port}` : `PASS - touch over USB on ${port} lands where /api/touch does`)
  process.exit(failed ? 1 : 0)
}

function main() {
  const args = process.argv.slice(2)
  const opt = (name, fallback) => {
    const i = args.indexOf(`--${name}`)
    return i >= 0 && args[i + 1] ? args[i + 1] : fallback
  }
  const port = opt("port", "COM3")
  const numbers = args.slice(1).filter((a, i, all) => !a.startsWith("--") && !(all[i - 1] || "").startsWith("--")).map(Number)
  switch (args[0]) {
    case "tap":
      console.log(tap(port, numbers[0], numbers[1]))
      break
    case "hold":
      console.log(hold(port, numbers[0], numbers[1], numbers[2]))
      break
    case "touch": {
      const points = []
      for (let i = 0; i + 1 < numbers.length; i += 2) points.push([numbers[i], numbers[i + 1]])
      console.log(touch(port, points))
      break
    }
    case "release":
      console.log(release(port))
      break
    case "check":
      // No board on that port: skipped, never silently (test-all's exit 2).
      // send() answers "" for a port that is not there.
      if (send(port, "hil?", 2000) === "") {
        console.warn(`SKIPPED - nothing to open on ${port}`)
        process.exit(2)
      }
      return check(port, opt("device", "192.168.1.117")).catch((e) => {
        // No board on that port: skipped, never silently (test-all's exit 2).
        if (/could not open port|FileNotFoundError|PermissionError/.test(String(e.message) + String(e.stderr ?? ""))) {
          console.warn(`SKIPPED - nothing to open on ${port}`)
          process.exit(2)
        }
        console.error(`FAIL - ${e.message}`)
        process.exit(1)
      })
    default:
      console.error("usage: node hil/usb-touch.js tap|hold|touch|release|check ... [--port COMn] [--device ip]")
      process.exit(2)
  }
}

module.exports = { send, tap, hold, touch, release, listen }

if (require.main === module) main()
