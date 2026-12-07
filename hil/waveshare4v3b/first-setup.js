#!/usr/bin/env node
// A first setup with no phone and no access point (designer
// docs/2026-11-18-device-settings.md decisions 1 and 5; issue #81;
// tasks/device-settings-todo.md checkpoint 3):
//
//  1. The whole chip erased and the factory image written
//     (hil/factory-flash/run.js) - no WiFi, no broker, no project, the test
//     interface off: a board as it comes from the factory.
//  2. It starts on the status screen: WiFi and MQTT «Not set up» in red, no
//     «…-setup» access point in the air.
//  3. WiFi through the settings alone: the list, the network, its password
//     on the screen's keyboard. WiFi green.
//  4. The broker through the settings alone: «Host» typed. MQTT green.
//     The screen is read over USB too (hil-snap, hil/usb-snap.js): in step
//     2 with no network at all, in step 5 against /snapshot.bmp.
//  5. A project deployed as the designer deploys it, over MQTT
//     (hil/deploy-check.js): the board runs it, the settings closed. For
//     that one check the test interface goes on over USB, as on any bench
//     board - the user's way needs none.
//
//   SCHALTLI_FACTORY_FLASH=1 node -r ./hil/device-auth.js hil/waveshare4v3b/first-setup.js --device 192.168.1.117 --port COM3 [--broker 192.168.1.50:1883]
//
// The knob and the T-Encoder Pro (tasks/device-settings-todo.md K2): their
// device id, and the ring for every tap and every key typed - confirmed by a
// tap beside the items on the knob, which has no key, by the key on the
// T-Encoder Pro (hil/device-settings-ui.js):
//
//   ... first-setup.js --device 192.168.1.114 --port COM4 --device-id waveshare-knob-1v8 --ring tap
//   ... first-setup.js --device 192.168.1.58 --port COM9 --device-id lilygo-t-encoder-pro --ring key
//
// The PaperS3 by taps (P2):
//
//   ... first-setup.js --device 192.168.1.118 --port COM5 --device-id m5stack-papers3
//
// Armed by SCHALTLI_FACTORY_FLASH like factory-flash/run.js, and for the
// same reason: it throws away the board's credentials and settings. Without
// it, exit 2. The broker is the one the board has before (read over USB),
// or --broker. The network and its password are this bench's
// (SCHALTLI_HOME_WIFI_SSID / _PASSWORD in .env.local). Needs the designer
// (npm run dev) and the broker (npm run hil:broker) for step 5.

const fs = require("fs")
const path = require("path")
const { spawnSync, execFileSync } = require("child_process")
const { send, tap } = require("../usb-touch")
const { forPort, item, sleep } = require("../device-settings-ui")

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const DEVICE = opt("device", "192.168.1.117")
const PORT = opt("port", "COM3")
const DEVICE_ID = opt("device-id", "waveshare-touch-lcd-4v3b")
const REPO_ROOT = path.join(__dirname, "..", "..")

function envLocal() {
  const env = {}
  const file = path.join(REPO_ROOT, ".env.local")
  if (!fs.existsSync(file)) return env
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
    if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2")
  }
  return env
}
const ENV = envLocal()
// --network camper: the van's WiFi instead (SCHALTLI_CAMPER_WIFI_SSID /
// _PASSWORD, as hil/boards-network.js), for the installation video.
const NETWORK = opt("network", "home") === "camper" ? "CAMPER" : "HOME"
const SSID = process.env[`SCHALTLI_${NETWORK}_WIFI_SSID`] ?? ENV[`SCHALTLI_${NETWORK}_WIFI_SSID`] ?? (NETWORK === "HOME" ? "datentrampolin" : "GL-X3000-378")
const PASSWORD = process.env[`SCHALTLI_${NETWORK}_WIFI_PASSWORD`] ?? ENV[`SCHALTLI_${NETWORK}_WIFI_PASSWORD`]

// The film (docs/video/installation-drehbuch.md, chapter 8): with
// --frames <dir>, a picture of the screen over USB (hil-snap,
// hil/usb-snap.js) after every tap and at each step, numbered, and
// frames.json saying which tap came before which picture, for the cut to
// draw the finger. --no-flash starts from a board someone else has just
// flashed - in the film, the flasher page - instead of erasing it here, and
// needs no arming. --stop-after 4 ends once MQTT is green.
const FRAMES = opt("frames", null)
const NO_FLASH = args.includes("--no-flash")
const STOP_AFTER = Number(opt("stop-after", "5"))
// --idle-never: «Idle after» set to «Never» before step 3, back to «15 s»
// after step 4, both with no picture. Pictures over USB take 3 to 20 s with
// the WiFi up, and 15 s of no touch darkened the display and closed the
// keyboard mid-word (2026-12-07). The film shows no Display page, so nothing
// of this is seen; the board ends as it started.
const IDLE_NEVER = args.includes("--idle-never")
const { snap, snapPng, sameAsHttp } = require("../usb-snap")
const shots = []
let lastPage = null

// The taps that set the radio working - «WiFi» starts a search, «OK» joins
// the network, «Save» the broker - get no picture: hil-snap's seconds of
// USB right then kept the search from ever listing the van (2026-12-07,
// the same search alone: 3 s). What they lead to has its own picture.
let radioBusy = false // also: no picture after each tap while set
async function radioTap(act) {
  radioBusy = true
  try {
    await act()
  } finally {
    radioBusy = false
  }
}
// The keyboard shows the WiFi password as typed: on that page the line is
// pixelated before the picture is written, so no frame ever holds it.
function hidePassword(file, page) {
  if (page?.page !== "wifi-password") return
  const line = page.items.find((i) => i.kind === "text")
  if (!line) return
  const { PNG } = require("pngjs")
  const png = PNG.sync.read(fs.readFileSync(file))
  const B = 12
  for (let by = line.y; by < line.y + line.h; by += B) {
    for (let bx = line.x; bx < line.x + line.w; bx += B) {
      const sum = [0, 0, 0]
      let n = 0
      for (let y = by; y < Math.min(by + B, line.y + line.h, png.height); y++)
        for (let x = bx; x < Math.min(bx + B, line.x + line.w, png.width); x++) {
          const o = (y * png.width + x) * 4
          sum[0] += png.data[o]; sum[1] += png.data[o + 1]; sum[2] += png.data[o + 2]; n++
        }
      for (let y = by; y < Math.min(by + B, line.y + line.h, png.height); y++)
        for (let x = bx; x < Math.min(bx + B, line.x + line.w, png.width); x++) {
          const o = (y * png.width + x) * 4
          png.data[o] = sum[0] / n; png.data[o + 1] = sum[1] / n; png.data[o + 2] = sum[2] / n
        }
    }
  }
  fs.writeFileSync(file, PNG.sync.write(png))
}

async function frame(what, tapped = null) {
  if (!FRAMES) return
  fs.mkdirSync(FRAMES, { recursive: true })
  const file = `${String(shots.length + 1).padStart(3, "0")}-${what}.png`
  // The page before the picture and after it: pixelated if either is the
  // password page, so a page that changes in between cannot let it through.
  // A page that could not be read counts as the password page if that was
  // the last one seen.
  const read = () => {
    const page = ui()
    if (page) lastPage = page
    return page ?? lastPage
  }
  const before = read()
  try {
    snapPng(PORT, path.join(FRAMES, file), { deadlineMs: 6000 })
  } catch (e) {
    // One picture missing does not end the film: said, and left out.
    console.log(`  (no picture «${what}»: ${e.message})`)
    return
  }
  const after = read()
  hidePassword(path.join(FRAMES, file), before)
  hidePassword(path.join(FRAMES, file), after)
  shots.push({ file, what, tap: tapped, at: new Date().toISOString() })
  fs.writeFileSync(path.join(FRAMES, "frames.json"), JSON.stringify(shots, null, 2))
}

const { ui, until, tapItem, wake, type, clearLine } = forPort(PORT, {
  // After a tap the board redraws within a few hundred ms (the keyboard's
  // line, a page); the picture waits for that.
  afterTap: FRAMES ? async (x, y) => { if (!radioBusy) { await sleep(400); await frame("tap", [x, y]) } } : null,
  // A picture with its page reads takes some 5 s: kept awake past 8 s.
  keepAwakeMs: FRAMES ? 8000 : 0,
})
let failed = 0
const result = (ok, what) => {
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
}

// «Idle after» tapped round to `value` on the Display page and back to the
// main page, with no pictures.
async function idleAfter(value) {
  radioBusy = true
  try {
    await wake()
    await tapItem(ui(), "Display")
    let page = await until((p) => p.page === "display", 8000)
    for (let i = 0; i < 10 && item(page, "Idle after")?.detail !== value; i++) {
      await tapItem(page, "Idle after", 600)
      page = ui() ?? page
    }
    result(item(page, "Idle after")?.detail === value, `«Idle after» set to «${item(page, "Idle after")?.detail}» for the pictures`)
    await tapItem(page, "Back")
    await until((p) => p.page === "main", 8000)
  } finally {
    radioBusy = false
  }
}

async function main() {
  if (!NO_FLASH && process.env.SCHALTLI_FACTORY_FLASH !== "1") {
    console.warn("SKIPPED - erases the whole chip; arm it with SCHALTLI_FACTORY_FLASH=1")
    process.exit(2)
  }
  if (!PASSWORD) {
    console.warn(`SKIPPED - no SCHALTLI_${NETWORK}_WIFI_PASSWORD in .env.local`)
    process.exit(2)
  }
  // The broker to type in: --broker, or the one the settings show now.
  let broker = opt("broker", null)
  if (!broker) {
    const page = ui()
    const detail = item(page, "MQTT")?.detail ?? ""
    broker = /^([^ ]+:\d+)/.exec(detail)?.[1] ?? null
  }
  if (!broker) {
    console.warn("SKIPPED - no broker known: pass --broker <host:port>")
    process.exit(2)
  }
  const [brokerHost, brokerPort] = broker.split(":")
  console.log(`  the broker to set up: ${broker}`)

  // --- 1. Erased, the factory image written
  if (NO_FLASH) {
    console.log("  1. (--no-flash: the board as it was just flashed)")
  } else {
    console.log("  1. the whole chip erased, the factory image written")
    const flash = spawnSync(process.execPath, [path.join(REPO_ROOT, "hil", "factory-flash", "run.js"), "--device", DEVICE_ID, "--port", PORT], {
      stdio: "inherit",
      env: process.env,
    })
    if (flash.status !== 0) throw new Error(`factory-flash/run.js failed (exit ${flash.status})`)
    await sleep(5000)
  }

  // --- 2. The status screen, no access point
  console.log("  2. the status screen of an empty board")
  let page = await until((p) => p.page === "main" && item(p, "WiFi")?.detail === "Not set up", 30000)
  result(page?.page === "main", `it starts on the status screen: «${page?.page}»`)
  result(item(page, "WiFi")?.detailTone === "alarm", `WiFi «${item(page, "WiFi")?.detail}» in red`)
  result(item(page, "MQTT")?.detail === "Not set up" && item(page, "MQTT")?.detailTone === "alarm", `MQTT «${item(page, "MQTT")?.detail}» in red`)
  result(!item(page, "Close"), "no «Close»: no project")
  // What the glass shows, with no network: hil-snap over USB (2026-12-07).
  try {
    const shot = snap(PORT)
    const firstPixel = shot.rgb.subarray(0, 3)
    let other = 0
    for (let i = 3; i < shot.rgb.length; i += 3) if (shot.rgb[i] !== firstPixel[0] || shot.rgb[i + 1] !== firstPixel[1] || shot.rgb[i + 2] !== firstPixel[2]) other++
    result(shot.width > 0 && other > shot.width, `hil-snap over USB, no network: ${shot.width} x ${shot.height}, not one colour`)
  } catch (e) {
    result(false, `hil-snap over USB, no network: ${e.message}`)
  }
  await frame("start")
  // From here to the broker the board must not restart: hil-diag's uptime
  // only grows, and if not, its «last reset» says why (2026-12-07).
  const uptime = () => {
    const d = send(PORT, "hil-diag", 5000) || ""
    return { ms: Number(/uptime (\d+) ms/.exec(d)?.[1] ?? NaN), reset: /last reset ([^,]+)/.exec(d)?.[1] ?? "?" }
  }
  const startedUp = uptime()
  const stillUp = (what) => {
    const now = uptime()
    result(now.ms > startedUp.ms, `no restart through ${what}: up ${now.ms} ms${now.ms > startedUp.ms ? "" : `, last reset ${now.reset}`}`)
  }
  try {
    const seen = execFileSync("netsh", ["wlan", "show", "networks"], { encoding: "utf8", timeout: 15000 })
    result(!new RegExp(`${DEVICE_ID}-setup`).test(seen), `no «${DEVICE_ID}-setup» access point in the air`)
  } catch {
    console.log("  (this PC has no WiFi to look for an access point with - skipped)")
  }

  if (IDLE_NEVER) await idleAfter("Never")

  // --- 3. WiFi through the settings
  console.log("  3. WiFi through the settings")
  await tapItem(page, "Schaltli is running") // wakes a dark display
  await radioTap(() => tapItem(page, "WiFi"))
  // Waited for in turns shorter than «Idle after» (15 s from the factory): a
  // wait with no touch let the display go dark and the page close
  // (2026-12-07). Between turns the title is tapped, which keeps it awake and
  // nothing else; «Scan» only every second turn, since every «Scan» starts
  // the search over - tapped every 8 s, it never finished. If the page closed
  // after all: wake, and open it again.
  const listed = (p) => p?.page === "wifi" && p.items.some((i) => i.kind === "network" && i.label === SSID)
  page = await until((p) => listed(p) || p.page === "main", 6000)
  for (let turn = 1; turn <= 20 && !listed(page); turn++) {
    if (page?.page === "wifi") {
      const title = page.items.find((i) => i.kind === "title")
      if (turn % 2 === 0 && item(page, "Scan")) await radioTap(() => tapItem(page, "Scan", 1500))
      else if (title) tap(PORT, title.x + (title.w >> 1), title.y + (title.h >> 1))
    } else {
      await wake()
      await radioTap(() => tapItem(ui(), "WiFi"))
    }
    page = await until((p) => listed(p) || p.page === "main", 6000)
  }
  const row = page?.items.find((i) => i.kind === "network" && i.label === SSID)
  if (!row) throw new Error(`«${SSID}» is not in the list`)
  await frame("wifi-list")
  await tapItem(page, SSID, 0)
  await sleep(1000)
  await type(PASSWORD)
  await radioTap(() => tapItem(ui(), "OK", 1500))
  page = await until((p) => p.page === "main" && item(p, "WiFi")?.detailTone === "good", 60000)
  result(item(page, "WiFi")?.detailTone === "good", `WiFi green: «${item(page, "WiFi")?.detail}»`)
  await frame("wifi-green")
  stillUp("the WiFi")

  // --- 4. The broker through the settings
  console.log("  4. the broker through the settings")
  // Waiting for the WiFi can outlast «Idle after» (15 s from the factory):
  // the display is dark then, and a tap on «MQTT» would only wake it.
  await wake()
  // With the WiFi up the USB loses more, and a picture after every digit
  // did not fit into «Idle after» any more (2026-12-07): three pictures here
  // - the page, the address set, «connected».
  radioBusy = true
  await tapItem(page, "MQTT")
  page = await until((p) => p.page === "mqtt", 8000)
  radioBusy = false
  await frame("mqtt-page")
  radioBusy = true
  await tapItem(page, "Host")
  await clearLine()
  await type(brokerHost)
  await tapItem(ui(), "OK", 900)
  if (brokerPort && brokerPort !== "1883") {
    await tapItem(ui(), "Port")
    await clearLine()
    await type(brokerPort)
    await tapItem(ui(), "OK", 900)
  }
  // The address in «Host», the keyboard closed: the page stands still for
  // its picture, the last tap only just done.
  radioBusy = false
  await frame("host-set")
  radioBusy = true
  await tapItem(ui(), "Save", 1500)
  radioBusy = false
  page = await until((p) => p.page === "main" && item(p, "MQTT")?.detailTone === "good", 30000)
  result(item(page, "MQTT")?.detail === `${broker} - connected`, `MQTT green: «${item(page, "MQTT")?.detail}»`)
  await frame("mqtt-green")
  stillUp("the broker")
  if (IDLE_NEVER) await idleAfter("15 s")
  if (STOP_AFTER <= 4) {
    console.log(failed ? `FAIL - the first setup of ${DEVICE_ID}, to the broker` : `PASS - the first setup of ${DEVICE_ID}, to the broker (--stop-after 4)`)
    process.exit(failed ? 1 : 0)
  }

  // --- 5. A project over MQTT
  console.log("  5. a project deployed over MQTT")
  const { HIL_PASSWORD } = require("../device-auth")
  const on = send(PORT, `hil-on ${HIL_PASSWORD}`)
  if (!/test interface on/.test(on)) throw new Error(`hil-on was not taken: ${on.trim().slice(0, 80)}`)
  await sleep(25000)
  // The settings stand still now, and the network is there: the picture
  // over USB is the one over HTTP, pixel for pixel.
  try {
    const same = await sameAsHttp(PORT, DEVICE)
    result(same.same, `hil-snap over USB = /snapshot.bmp over HTTP: ${same.detail}`)
  } catch (e) {
    result(false, `hil-snap over USB = /snapshot.bmp over HTTP: ${e.message}`)
  }
  const deploy = spawnSync(process.execPath, ["-r", path.join(REPO_ROOT, "hil", "device-auth.js"), path.join(REPO_ROOT, "hil", "deploy-check.js"), "--device", DEVICE], {
    stdio: "inherit",
    env: process.env,
    cwd: REPO_ROOT,
  })
  result(deploy.status === 0, `deploy-check.js: the designer's deploy over MQTT landed (exit ${deploy.status})`)
  page = await until((p) => p.page === "none", 20000)
  result(page?.page === "none", `the board runs the project, the settings closed: «${page?.page}»`)

  console.log(failed ? `FAIL - the first setup of ${DEVICE_ID}` : `PASS - the first setup of ${DEVICE_ID}: erased to WiFi, broker and project with no phone and no access point`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  // Whether the board restarted on the way, and why: the usual cause of a
  // page that is suddenly not there.
  try {
    const d = send(PORT, "hil-diag", 5000) || ""
    console.error(`  the board: up ${/uptime (\d+) ms/.exec(d)?.[1] ?? "?"} ms, last reset ${/last reset ([^,]+)/.exec(d)?.[1] ?? "?"}`)
  } catch {}
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
