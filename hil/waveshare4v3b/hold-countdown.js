// Proves the setup hold's countdown on the RGB boards (the 4.3B, the 4"):
// it fits the panel, and drawing it lights a panel that had gone dark.
//
// What is left of setup-screen.js, which checked the access point's setup
// screen - its QR code, its text, its countdown - until the access point
// went on every board (2026-11-28, docs/2026-11-18-device-settings.md
// decision 1, tasks/device-settings-todo.md R1). The hold's countdown it
// checked as well stayed: the hold still opens the device settings where a
// project has no «Open device settings» button (decision 7).
//
// Why this is a test and not a note (2026-10-31): the countdown's second line
// ran off both sides of the 4"'s 480, seen only by hand, and the 4"'s
// measuring square came up black on a panel that had gone dark.
//
// GET /api/debug?set=holdcountdown=<seconds left> draws the countdown a held
// finger sees, without the finger - a snapshot taken during a real hold would
// lift it - and holds it until ?set=aspect=0. This asserts:
//
//   0. drawn on a dark panel, it turns the backlight on
//   1. it draws something, and nothing within 16px of the panel's edge
//
// Run: node hil/waveshare4v3b/hold-countdown.js --device <ip>
// Exit 0 pass, 1 fail, 2 device not reachable (skipped, loudly).

const http = require("http")

// The outer band that must stay black. Below the adapter's 32px margin, so a
// line that ends exactly at the margin still passes.
const EDGE_PX = 16

function parseArgs(argv) {
  const args = { device: process.env.HIL_WAVESHARE_4V3B_DEVICE || "192.168.1.117" }
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--device") args.device = argv[++i]
  }
  return args
}

function request(method, url, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, timeout: timeoutMs }, (res) => {
      const chunks = []
      res.on("data", (c) => chunks.push(c))
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }))
    })
    req.on("timeout", () => {
      req.destroy()
      reject(new Error(`${method} ${url} timed out after ${timeoutMs}ms`))
    })
    req.on("error", reject)
    req.end()
  })
}

// The snapshot is an uncompressed BMP of the canvas: whether a pixel is lit.
function decodeBmp(buf) {
  if (buf.toString("ascii", 0, 2) !== "BM") throw new Error("snapshot is not a BMP")
  const offset = buf.readUInt32LE(10)
  const width = buf.readInt32LE(18)
  const rawHeight = buf.readInt32LE(22)
  const bytesPerPixel = buf.readUInt16LE(28) / 8
  if (bytesPerPixel !== 3 && bytesPerPixel !== 4) throw new Error(`unsupported BMP depth ${bytesPerPixel * 8}`)
  const height = Math.abs(rawHeight)
  const rowSize = Math.ceil((width * bytesPerPixel) / 4) * 4
  const lit = (x, y) => {
    const srcY = rawHeight > 0 ? height - 1 - y : y
    const s = offset + srcY * rowSize + x * bytesPerPixel
    return (buf[s] | buf[s + 1] | buf[s + 2]) !== 0
  }
  return { width, height, lit }
}

async function main() {
  const { device } = parseArgs(process.argv)
  const base = `http://${device}`

  try {
    const probe = await request("GET", `${base}/api/debug`, 4000)
    if (probe.status !== 200) throw new Error(`status ${probe.status}`)
  } catch (e) {
    console.warn(`SKIPPED - test interface not reachable at ${base}/api/debug (${e.message}); set HIL_WAVESHARE_4V3B_DEVICE to override`)
    process.exit(2)
  }

  const failures = []
  const check = (ok, what) => {
    console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
    if (!ok) failures.push(what)
  }

  // A countdown drawn on a panel that has gone dark must light it: while it
  // is up the board reads no touch, so nothing else could. Waited for when
  // the board blanks soon enough to wait for; the debug page says when.
  const debugText = async () => (await request("GET", `${base}/api/debug`)).body.toString("utf8")
  const blankAfter = Number((/blanking after (\d+) s/.exec(await debugText()) || [])[1] || 0)
  const waitForDark = blankAfter > 0 && blankAfter <= 30

  try {
    if (waitForDark) await new Promise((r) => setTimeout(r, (blankAfter + 3) * 1000))
    const wasDark = /display off/.test(await debugText())

    const held = await request("GET", `${base}/api/debug?set=holdcountdown=3`)
    if (!held.body.toString("utf8").includes("hold countdown drawn")) {
      throw new Error(`the firmware does not know ?set=holdcountdown - flash a build from 2026-10-31 or later:\n${held.body}`)
    }
    if (wasDark) check(/display on/.test(await debugText()), "0. drawn on a dark panel, the countdown turned the backlight on")
    else console.log(`  (0. not checked: the panel did not go dark${waitForDark ? "" : `, blanking after ${blankAfter} s`})`)

    const shot = await request("GET", `${base}/snapshot.bmp`)
    if (shot.status !== 200) throw new Error(`GET /snapshot.bmp returned ${shot.status}`)
    const img = decodeBmp(shot.body)
    let edge = 0
    let drawn = 0
    for (let y = 0; y < img.height; y++)
      for (let x = 0; x < img.width; x++) {
        if (!img.lit(x, y)) continue
        drawn++
        if (x < EDGE_PX || x >= img.width - EDGE_PX || y < EDGE_PX || y >= img.height - EDGE_PX) edge++
      }
    check(drawn > 0 && edge === 0, `1. the setup hold's countdown fits the panel (${drawn} pixels drawn, ${edge} within ${EDGE_PX}px of the edge)`)
  } finally {
    const restore = await request("GET", `${base}/api/debug?set=aspect=0`)
    if (restore.status !== 200) console.warn(`could not put the project back: ?set=aspect=0 returned ${restore.status}`)
  }

  if (failures.length > 0) {
    console.error(`\nFAIL - ${failures.length} check(s) failed`)
    process.exit(1)
  }
  console.log(`\nPASS - the setup hold's countdown holds on ${device}`)
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
