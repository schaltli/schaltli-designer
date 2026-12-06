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
const { loadDdf } = require("./conformance/ddf")
const { buildProject } = require("./conformance/build-project")
const { comparePixels } = require("./report-template")
const { deviceTag } = require("./device-tag")

const DESIGNER_URL = process.env.DESIGNER_URL || "http://localhost:3000"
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
  ]
  return project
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
    try {
      execFileSync("curl", ["-s", "--show-error", "-m", "25", "-F", `file=@${zipPath}`, ddf.testInterface.uploadUrl])
    } catch (err) {
      if (err.status === 6 || err.status === 7) throw new Error(`the upload never reached ${ddf.testInterface.uploadUrl}`)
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

    const compare = async (label, set, clock) => {
      const file = label.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "")
      await get(`${base}/api/debug?set=${encodeURIComponent(set)}`)
      await sleep((ddf.testInterface.postRenderSettleMs || 0) + 2500)
      const devicePath = path.join(OUT_DIR, `device-${file}.bmp`)
      fs.writeFileSync(devicePath, Buffer.from(await (await fetch(`${base}/snapshot.bmp`, { signal: AbortSignal.timeout(45000) })).arrayBuffer()))
      const dataUrl = await page.evaluate((req) => window.__renderScreenForTest(req), {
        quantize: ddf.testInterface.snapshotQuantize || "rgb565",
        pullTabs: ddf.pullTabs,
        project,
        screenIndex: 0,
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
