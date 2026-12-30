// What a board's screen shows, over USB (schaltli-firmware
// TestInterfaceSwitch.h, hil-snap): /snapshot.bmp for a board with no
// network. How a first setup is filmed and checked from an erased chip on
// (docs/video/installation-drehbuch.md, 2026-12-07), before the board knows
// a WiFi. No password, as the touch lines over USB.
//
//   node hil/usb-snap.js out.png [--port COM10]
//
// The board answers one line a row, each with its own CRC-32, because a byte
// goes missing on the S3's own USB now and then. Where the board froze the
// picture in a copy («copy», boards with PSRAM), the rows that went missing
// are asked for again from that copy (hil-snap-rows). Without one («live»,
// the knob), the whole picture is asked for again, and rows of an earlier
// try fill the gaps only if the screen stood still between the tries - the
// rows are never stitched from two different pictures.
//
// Scripts take `snap(port)` -> { width, height, rgb } (8 bits a channel,
// RGB565 widened by bit replication as /snapshot.bmp does) and
// `snapPng(port, file)`.
//
// Without --port: COM10, the Waveshare 4" (hil/README.md). PlatformIO's own
// Python and its pyserial, DTR and RTS held low while the port opens, as in
// usb-touch.js: on the S3's own USB those lines are a reset.

const { execFileSync } = require("child_process")
const fs = require("fs")
const os = require("os")
const path = require("path")
const zlib = require("zlib")

function python() {
  const candidates = [
    path.join(os.homedir(), ".platformio", "penv", "Scripts", "python.exe"),
    path.join(os.homedir(), ".platformio", "penv", "bin", "python"),
  ]
  const found = candidates.find((p) => fs.existsSync(p))
  if (!found) throw new Error("PlatformIO's Python was not found (~/.platformio/penv) - it brings pyserial")
  return found
}

// Writes `line` (hil-snap, or hil-snap-rows a b), returns what came until
// «[hil] snap end» (or «snap none», «refused») or the time ran out.
function read(port, seconds, line = "hil-snap") {
  const script = `
import serial, sys, time
s = serial.Serial()
s.port = sys.argv[1]
s.baudrate = 115200
s.timeout = 0.05
s.dtr = False
s.rts = False
s.open()
time.sleep(0.3)
s.reset_input_buffer()
s.write((sys.argv[3] + "\\n").encode())
s.flush()
end = time.time() + float(sys.argv[2])
out = bytearray()
last = time.time()
while time.time() < end:
    got = s.read(65536)
    if got:
        out += got
        last = time.time()
    if b"[hil] snap end" in out or b"[hil] snap none" in out or b"[hil] refused" in out:
        out += s.read(256)
        break
    # The board gives up a picture when its USB has had no room for a second
    # (the radio starting, 2026-12-07): 1.5 s of silence after the first
    # bytes is that, not a slow board - waiting the whole time out cost 15 s.
    if out and time.time() - last > 1.5:
        break
    # Nothing at all for 3 s: the line itself got lost on the way to the
    # board (21 s once, 2026-12-07) - asked again rather than waited out.
    if not out and time.time() - last > 3:
        break
s.close()
sys.stdout.buffer.write(bytes(out))
`
  return execFileSync(python(), ["-c", script, port, String(seconds), line], {
    encoding: "latin1",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  })
}

// One frame from what the board sent, or the reason there is none. `earlier`
// is the rows a previous try brought ({ width, height, rows }): they fill
// this try's gaps, but only if every row both tries brought is the same -
// then the screen stood still between them, and nothing is stitched from
// two different pictures.
function parse(out, earlier = null) {
  if (out.includes("[hil] snap none")) return { error: "the board has no screen to show yet («snap none»)" }
  const head = out.match(/\[hil\] snap (\d+) (\d+)/)
  // The head line can get lost like any row: then asked again.
  if (!head) return { error: /\[hil\] px /.test(out) ? "the «[hil] snap» line got lost" : out.trim() ? "no «[hil] snap» line in the answer - firmware without hil-snap?" : "no answer" }
  const width = Number(head[1])
  const height = Number(head[2])
  // «copy»: the board froze this picture and hil-snap-rows sends rows of it
  // again. Older firmware of the same day says neither: taken as «live».
  const copy = /\[hil\] snap \d+ \d+ copy/.test(out)
  const rows = rowsOf(out, width, height)
  if (earlier && earlier.width === width && earlier.height === height) {
    const steady = rows.every((r, y) => !r || !earlier.rows[y] || r.equals(earlier.rows[y]))
    if (steady) for (let y = 0; y < height; y++) rows[y] = rows[y] || earlier.rows[y]
  }
  const frame = frameOf(rows, width, height)
  if (frame.partial) frame.partial.copy = copy
  return frame
}

// The rows of hil-snap-rows' answer laid into a partial frame of the same
// frozen picture; the frame, complete or with what is still missing.
function fillFrom(out, partial) {
  if (!/\[hil\] snap rows \d+ \d+ copy/.test(out)) return frameOf(partial.rows, partial.width, partial.height)
  const again = rowsOf(out, partial.width, partial.height)
  // Array.from, not map: the rows have holes where rows are missing, and map
  // skips holes.
  const rows = Array.from(partial.rows, (r, y) => r || again[y])
  const frame = frameOf(rows, partial.width, partial.height)
  if (frame.partial) frame.partial.copy = true
  return frame
}

function rowsOf(out, width, height) {
  const rows = new Array(height)
  for (const m of out.matchAll(/\[hil\] px (\d+) ([0-9a-f]{8}) ([A-Za-z0-9+/=]+)/g)) {
    const y = Number(m[1])
    if (y >= height || rows[y]) continue
    const bytes = Buffer.from(m[3], "base64")
    if (bytes.length !== width * 2) continue
    if ((zlib.crc32(bytes) >>> 0).toString(16).padStart(8, "0") !== m[2]) continue
    rows[y] = bytes
  }
  return rows
}

function frameOf(rows, width, height) {
  const missing = []
  for (let y = 0; y < height; y++) if (!rows[y]) missing.push(y)
  if (missing.length) return { error: `${missing.length} of ${height} rows missing or broken (first ${missing[0]})`, partial: { width, height, rows } }
  const rgb = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = rows[y][2 * x] | (rows[y][2 * x + 1] << 8)
      const r5 = (px >> 11) & 0x1f
      const g6 = (px >> 5) & 0x3f
      const b5 = px & 0x1f
      const o = (y * width + x) * 3
      rgb[o] = (r5 << 3) | (r5 >> 2)
      rgb[o + 1] = (g6 << 2) | (g6 >> 4)
      rgb[o + 2] = (b5 << 3) | (b5 >> 2)
    }
  }
  return { width, height, rgb }
}

// `deadlineMs`: give up once that much time has gone, whatever is left -
// first-setup.js --frames would rather leave a picture out than let «Idle
// after» close the page meanwhile (42 s for one picture once, with the
// board on WiFi, 2026-12-07).
function snap(port = "COM10", { tries = 6, seconds = 15, deadlineMs = 0 } = {}) {
  const until = deadlineMs ? Date.now() + deadlineMs : Infinity
  const left = () => Math.max(1, Math.min(seconds, (until - Date.now()) / 1000))
  let last = ""
  let earlier = null
  for (let i = 0; i < tries && Date.now() < until; i++) {
    // A breath between tries: while a board joins a WiFi its USB answers
    // little for a few seconds (2026-12-07, four tries in a row empty).
    if (i > 0) execFileSync(python(), ["-c", "import time; time.sleep(1)"])
    let frame = parse(read(port, left()), earlier)
    // From the board's copy: only the rows that went missing, from the same
    // picture, a fraction of a second each time.
    for (let again = 0; frame.partial?.copy && again < 4 && Date.now() < until; again++) {
      const missing = []
      for (let y = 0; y < frame.partial.height; y++) if (!frame.partial.rows[y]) missing.push(y)
      frame = fillFrom(read(port, left(), `hil-snap-rows ${missing[0]} ${missing[missing.length - 1]}`), frame.partial)
    }
    if (!frame.error) return frame
    last = frame.error
    earlier = frame.partial ?? null
    if (/snap none/.test(last)) break
  }
  throw new Error(`hil-snap on ${port}: ${last || "out of time"}`)
}

function writePng({ width, height, rgb }, file) {
  const { PNG } = require("pngjs")
  const png = new PNG({ width, height })
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    png.data[j] = rgb[i]
    png.data[j + 1] = rgb[i + 1]
    png.data[j + 2] = rgb[i + 2]
    png.data[j + 3] = 255
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, PNG.sync.write(png))
}

function snapPng(port, file, options = {}) {
  const frame = snap(port, options)
  writePng(frame, file)
  return { width: frame.width, height: frame.height }
}

// /snapshot.bmp's 24-bit BMP as the same { width, height, rgb } as snap().
function bmpToRgb(buf) {
  if (buf.toString("ascii", 0, 2) !== "BM") throw new Error("not a BMP")
  const offset = buf.readUInt32LE(10)
  const width = buf.readInt32LE(18)
  const rawHeight = buf.readInt32LE(22)
  const height = Math.abs(rawHeight)
  const rowSize = Math.ceil((width * 3) / 4) * 4
  const rgb = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++) {
    const srcY = rawHeight > 0 ? height - 1 - y : y
    for (let x = 0; x < width; x++) {
      const s = offset + srcY * rowSize + x * 3
      const o = (y * width + x) * 3
      rgb[o] = buf[s + 2]
      rgb[o + 1] = buf[s + 1]
      rgb[o + 2] = buf[s]
    }
  }
  return { width, height, rgb }
}

// Whether hil-snap over USB shows what /snapshot.bmp shows over the network:
// the same canvas, so every pixel the same. Needs the test interface on and
// a screen standing still (the settings, say). Run with -r ./hil/device-auth.js.
async function sameAsHttp(port, device) {
  const usb = snap(port)
  const r = await fetch(`http://${device}/snapshot.bmp`, { signal: AbortSignal.timeout(30000) })
  if (r.status !== 200) throw new Error(`/snapshot.bmp answered ${r.status}`)
  const http = bmpToRgb(Buffer.from(await r.arrayBuffer()))
  if (usb.width !== http.width || usb.height !== http.height) {
    return { same: false, detail: `${usb.width} x ${usb.height} over USB, ${http.width} x ${http.height} over HTTP` }
  }
  let differing = 0
  for (let i = 0; i < usb.rgb.length; i += 3) {
    if (usb.rgb[i] !== http.rgb[i] || usb.rgb[i + 1] !== http.rgb[i + 1] || usb.rgb[i + 2] !== http.rgb[i + 2]) differing++
  }
  return { same: differing === 0, detail: `${differing} of ${usb.width * usb.height} pixels differ` }
}

module.exports = { snap, snapPng, writePng, parse, fillFrom, bmpToRgb, sameAsHttp }

if (require.main === module) {
  const args = process.argv.slice(2)
  const at = args.indexOf("--port")
  const port = at >= 0 ? args[at + 1] : "COM10"
  const file = args.find((a, i) => !a.startsWith("--") && (at < 0 || i !== at + 1))
  if (!file) {
    console.error("usage: node hil/usb-snap.js out.png [--port COM10]")
    process.exit(2)
  }
  const started = Date.now()
  const { width, height } = snapPng(port, file)
  console.log(`${file}: ${width} x ${height}, ${Date.now() - started} ms`)
}
