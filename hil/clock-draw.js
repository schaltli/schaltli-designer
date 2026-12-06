#!/usr/bin/env node
// A board draws a Clock as the designer does, pixel for pixel
// (tasks/clock-todo.md C7, device contract §2.17). It installs a screen with
// Modern and VFD, pins the board's time through the
// test interface (/api/debug?set=clock=pin:...), and compares the board's
// snapshot with the designer's test-render of the same screen at the same
// time - then the same with no time (clock=none): no hands, the date empty.
//
//   node hil/clock-draw.js --device 192.168.1.117
//
// Without seconds the picture holds for the minute pinned, which is all the
// comparison needs. Needs the designer dev server and a firmware with the
// clock. Exit 0 pass, 1 fail, 2 the board is not reachable or does not
// declare `clock` (skipped, loudly).

const fs = require("fs")
const os = require("os")
const path = require("path")
const { execFileSync } = require("child_process")
const { chromium } = require("playwright")
const { Jimp } = require("jimp")
const mqtt = require("mqtt")
const { loadDdf } = require("./conformance/ddf")
const { buildProject } = require("./conformance/build-project")
const { comparePixels } = require("./report-template")
const { deviceTag } = require("./device-tag")

const DESIGNER_URL = process.env.DESIGNER_URL || "http://localhost:3000"
const BROKER_URL = process.env.HIL_MQTT_URL || process.env.HIL_BROKER_URL || "mqtt://localhost:1883"
const RUN = `${deviceTag()}-${Date.now().toString(36)}`
const OUT_DIR = path.join(__dirname, "clock-draw-report", deviceTag())
// Ten past ten, the watchmaker's hour: the hands apart, neither on a tick.
// A Saturday; in French, as a language other than the default reaches the
// device only as the project's names: «sam 5», «SAM».
const PINNED = "2026-12-05T10:09:00+01:00"

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function get(url, timeoutMs = 10000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
  return { status: res.status, body: await res.text() }
}

function clockProject(ddf, stamp) {
  const { project } = buildProject(ddf, { topicPrefix: `hil-clock-${RUN}` })
  const { width, height } = ddf.screen
  const round = (ddf.raw?.screen?.shape ?? ddf.screen.shape) === "round"
  const side = round ? Math.floor(Math.min(width, height) / Math.SQRT2) : Math.min(width, height)
  const inner = { x: Math.round((width - side) / 2), y: Math.round((height - side) / 2), w: side, h: side }
  // Modern above, VFD below it, both with their date and without seconds.
  const dial = Math.round(side * 0.48)
  const vfdW = Math.round(side * 0.92)
  const vfdH = Math.round(vfdW / 2)
  const gap = Math.round(side * 0.03)
  project.name = "HIL clock"
  project.fonts = ddf.fonts
  project.combinedTopics = []
  project.topics = []
  project.settings = { ...(project.settings || {}), dateLanguage: "fr" }
  project.screens = [
    {
      id: `clock-${stamp}`,
      name: "Clock",
      backgroundColor: "#ffffff",
      objects: [
        {
          id: "modern",
          type: "clock",
          zIndex: 1,
          x: inner.x + Math.round((side - dial) / 2),
          y: inner.y,
          width: dial,
          height: dial,
          properties: { style: "modern", showDate: true, showSeconds: false },
        },
        {
          id: "vfd",
          type: "clock",
          zIndex: 1,
          x: inner.x + Math.round((side - vfdW) / 2),
          y: inner.y + dial + gap,
          width: vfdW,
          height: vfdH,
          properties: { style: "vfd", showDate: true, showSeconds: false },
        },
      ],
    },
    // Style Text in the board's own fonts: the date before, after and below
    // the time, each aligned another way.
    {
      id: `clock-text-${stamp}`,
      name: "Text",
      backgroundColor: "#ffffff",
      objects: textClocks(ddf, inner, side),
    },
    // Flip clock with its date (no seconds: a pinned clock runs on), at rest after the change the pin makes.
    {
      id: `clock-flip-${stamp}`,
      name: "Flip",
      backgroundColor: "#ffffff",
      objects: [
        {
          id: "flip",
          type: "clock",
          zIndex: 1,
          x: inner.x + Math.round((side - vfdW) / 2),
          y: inner.y + Math.round((side - Math.round((vfdW * 170) / 200)) / 2),
          width: vfdW,
          height: Math.round((vfdW * 170) / 200),
          properties: { style: "flip", showDate: true, showSeconds: false },
        },
      ],
    },
    // The six dials after the gauge styles, three by two, each with its date.
    {
      id: `clock-dials-${stamp}`,
      name: "Dials",
      backgroundColor: "#ffffff",
      objects: dials(inner, side),
    },
  ]
  return project
}

function dials(inner, side) {
  const cell = Math.floor(side / 3)
  const top = inner.y + Math.round((side - 2 * cell) / 2)
  return ["pressure", "roadster", "cockpit", "rally", "engraving", "bluered"].map((style, i) => ({
    id: `dial-${style}`,
    type: "clock",
    zIndex: 1,
    x: inner.x + (i % 3) * cell,
    y: top + Math.floor(i / 3) * cell,
    width: cell,
    height: cell,
    properties: { style, showDate: true, showSeconds: false },
  }))
}

function textClocks(ddf, inner, side) {
  // A face of the middle size, as charts-draw.js picks one; 4-bit where the board has them.
  const fourBit = ddf.fonts.filter((f) => f.bpp === 4 && f.family !== "Seven Segment")
  const sorted = [...(fourBit.length ? fourBit : ddf.fonts)].filter((f) => f.family !== "Seven Segment").sort((a, b) => (a.size || 0) - (b.size || 0))
  const font = sorted[Math.floor(sorted.length * 0.4)]
  const line = font.size || 16
  const width = Math.round(side * 0.92)
  const x = inner.x + Math.round((side - width) / 2)
  const at = (row) => inner.y + Math.round(side * 0.08) + row * Math.round(line * 1.6)
  const clock = (id, row, height, properties) => ({
    id,
    type: "clock",
    zIndex: 1,
    x,
    y: at(row),
    width,
    height,
    properties: { style: "text", fontId: font.id, fontSize: line, color: "#1d1b20", showSeconds: false, ...properties },
  })
  return [
    clock("text-before", 0, line, { showDate: true, dateFormat: "medium", datePosition: "before", textAlign: "left" }),
    clock("text-after", 1, line, { showDate: true, dateFormat: "short", datePosition: "after", textAlign: "center" }),
    clock("text-below", 2, line * 2, { showDate: true, dateFormat: "long", datePosition: "below", textAlign: "right" }),
  ]
}

async function main() {
  let device = null
  for (let i = 2; i < process.argv.length; i++) if (process.argv[i] === "--device") device = process.argv[++i]
  if (!device) {
    console.error("usage: node hil/clock-draw.js --device <ip>")
    process.exit(1)
  }
  const base = `http://${device}`
  try {
    if ((await get(`${base}/api/debug`, 4000)).status !== 200) throw new Error()
  } catch {
    console.warn(`SKIPPED - ${device} not reachable`)
    process.exit(2)
  }
  const ddf = await loadDdf(device)
  if (!(ddf.supportedFeatures || []).includes("clock")) {
    console.warn(`SKIPPED - ${device} does not declare the feature clock`)
    process.exit(2)
  }
  console.log(`\n=== a clock drawn as the designer draws it (device: ${device}) ===`)
  const stamp = `${RUN}-${device.replace(/\./g, "-")}`
  const project = clockProject(ddf, stamp)

  let failures = 0
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.goto(`${DESIGNER_URL}/test-render`, { waitUntil: "domcontentloaded" })
    await page.waitForFunction(() => window.__testRenderReady === true, undefined, { timeout: 90000 })
    const zipPath = path.join(os.tmpdir(), `hil-clock-${stamp}.zip`)
    fs.writeFileSync(zipPath, Buffer.from(await page.evaluate((p) => window.__buildDeviceZipForTest(p), project), "base64"))
    // Four screens of faces and strips: a large zip, more than the usual 25 s
    // over WiFi. A failure other than the board restarting under the upload
    // (curl 52, an empty reply) stops the run, rather than comparing the
    // project that was there before.
    try {
      execFileSync("curl", ["-s", "--show-error", "-m", "180", "-F", `file=@${zipPath}`, ddf.testInterface.uploadUrl])
    } catch (err) {
      if (err.status !== 52) throw new Error(`the upload of ${Math.round(fs.statSync(zipPath).size / 1024)} KB failed (curl exit ${err.status})`)
    }
    // Back with the project: the debug page answers again and shows it.
    const deadline = Date.now() + 180000
    for (;;) {
      try {
        const d = JSON.parse((await get(`${base}/api/debug?set=clock`, 5000)).body)
        if (d && typeof d.has === "boolean") break
      } catch {}
      if (Date.now() > deadline) throw new Error("the board never came back with the project")
      await sleep(2000)
    }
    await sleep(3000)
    fs.mkdirSync(OUT_DIR, { recursive: true })

    // A board turns its panel off after a while untouched, and then draws
    // nothing until it wakes (rgbpanel main.cpp, !displayIsOff): woken
    // before each comparison over the command every device hears
    // (hil/device-commands.js). Without a broker, a run short enough not to need it.
    const wake = async () => {
      try {
        const client = await mqtt.connectAsync(BROKER_URL, { connectTimeout: 4000, reconnectPeriod: 0 })
        await client.publishAsync("schaltli/cmnd/device/all", "display-on", { qos: 1 })
        await client.endAsync()
        await sleep(800)
      } catch {}
    }
    const compare = async (label, set, clock, screenIndex = 0) => {
      const file = label.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "")
      await wake()
      await get(`${base}/api/debug?set=${encodeURIComponent(set)}`)
      await sleep((ddf.testInterface.postRenderSettleMs || 0) + 2500)
      const devicePath = path.join(OUT_DIR, `device-${file}.bmp`)
      fs.writeFileSync(devicePath, Buffer.from(await (await fetch(`${base}/snapshot.bmp`, { signal: AbortSignal.timeout(45000) })).arrayBuffer()))
      const dataUrl = await page.evaluate((req) => window.__renderScreenForTest(req), {
        quantize: ddf.testInterface.snapshotQuantize || "rgb565",
        pullTabs: ddf.pullTabs,
        project,
        screenIndex,
        topicOverrides: {},
        clock,
      })
      const expectedPath = path.join(OUT_DIR, `expected-${file}.png`)
      fs.writeFileSync(expectedPath, Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ""), "base64"))
      const [glass, want] = await Promise.all([Jimp.read(devicePath), Jimp.read(expectedPath)])
      const { dimensionMismatch, diffPixels, totalPixels } = comparePixels(glass, want)
      const ok = !dimensionMismatch && diffPixels === 0
      if (!ok && !dimensionMismatch) {
        const mask = glass.clone()
        for (let i = 0; i < mask.bitmap.data.length; i += 4) {
          const same = glass.bitmap.data[i] === want.bitmap.data[i] && glass.bitmap.data[i + 1] === want.bitmap.data[i + 1] && glass.bitmap.data[i + 2] === want.bitmap.data[i + 2]
          mask.bitmap.data[i] = same ? 12 : 255
          mask.bitmap.data[i + 1] = same ? 14 : 0
          mask.bitmap.data[i + 2] = same ? 16 : 255
        }
        await mask.write(path.join(OUT_DIR, `diff-${file}.png`))
      }
      console.log(`  ${ok ? "PASS" : "FAIL"} ${label} (${dimensionMismatch ? "dimension mismatch" : `${diffPixels}/${totalPixels} px differ`}) - ${OUT_DIR}`)
      if (!ok) failures++
    }

    await compare("Modern and VFD at 10:09 with their date", `clock=pin:${PINNED}`, PINNED)
    // What the pin's redraw of both clocks took, where the board says (rgbpanel).
    const redraw = /clock redraw: (.*)/.exec((await get(`${base}/api/debug`)).body)
    if (redraw) console.log(`  clock redraw: ${redraw[1]}`)
    await compare("Modern and VFD without a time: no hands, --:--, no date", "clock=none", "none")

    // Style Text, on the second screen.
    const ti = ddf.testInterface
    const switched = await fetch(ti.screenSwitchUrl, {
      method: ti.screenSwitchMethod || "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "index=1",
      signal: AbortSignal.timeout(20000),
    })
    if (!switched.ok) throw new Error(`screen switch to the Text screen: HTTP ${switched.status}`)
    await compare("Text: date before, after and below, at 10:09", `clock=pin:${PINNED}`, PINNED, 1)
    await compare("Text without a time: --:--, no date", "clock=none", "none", 1)

    // Flip clock, on the third screen: its cards at rest once the change has flipped.
    const toFlip = await fetch(ti.screenSwitchUrl, {
      method: ti.screenSwitchMethod || "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "index=2",
      signal: AbortSignal.timeout(20000),
    })
    if (!toFlip.ok) throw new Error(`screen switch to the Flip screen: HTTP ${toFlip.status}`)
    await compare("Flip clock with its date, its cards at rest", `clock=pin:${PINNED}`, PINNED, 2)
    await compare("Flip clock without a time: dashes on the cards", "clock=none", "none", 2)

    // The six dials, on the fourth screen.
    const toDials = await fetch(ti.screenSwitchUrl, {
      method: ti.screenSwitchMethod || "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "index=3",
      signal: AbortSignal.timeout(20000),
    })
    if (!toDials.ok) throw new Error(`screen switch to the Dials screen: HTTP ${toDials.status}`)
    await compare("The six dials at 10:09 with their date", `clock=pin:${PINNED}`, PINNED, 3)
    await compare("The six dials without a time", "clock=none", "none", 3)
  } finally {
    await browser.close()
    await get(`${base}/api/debug?set=clock=unpin`).catch(() => {})
  }
  console.log(failures === 0 ? `PASS - ${device}: the clock as the designer draws it` : `FAIL - ${device}`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((err) => {
  console.error(`FAILED: ${err.message}`)
  process.exit(1)
})
