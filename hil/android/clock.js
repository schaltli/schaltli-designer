#!/usr/bin/env node
// A Clock in the Android app (tasks/clock-todo.md C8, device contract §2.17):
// the app's time pinned through its test interface (/api/clock?set=...,
// mqtt/ClockSync.kt), and the hands read off the window's snapshot where
// e2e/clock.spec.ts reads them off the designer's - Modern at 10:09, the
// minute hand 50 units out at (132, 76), the hour hand 30 units out at
// (80, 86), the dial dark at six; with no time neither hand.
//
// The phone draws the designer's raster scaled by its density, so a point is
// read in the middle of its unit; the comparison is of where the hands are,
// not of every pixel (orchestrator.js says why a phone is measured so).
//
// Run: node -r ./hil/device-auth.js hil/android/clock.js
// Needs the dev server, the HIL broker and the app with its test interface on.
// Exit 0 pass, 1 fail, 2 skipped.
const fs = require("fs")
const path = require("path")
const mqtt = require("mqtt")
const { chromium } = require("playwright")
const { Jimp } = require("jimp")
const phoneApi = require("./phone")
const { phoneDdf } = require("./ddf-fonts")
const { deploy } = require("./bundle-deploy")

const DESIGNER_URL = process.env.DESIGNER_URL || "http://localhost:3000"
const BROKER_URL = process.env.HIL_MQTT_URL || process.env.HIL_BROKER_URL || "mqtt://localhost:1883"
const RUN = Date.now().toString(36)
const OUT_DIR = path.join(__dirname, "report", "clock")
// Without seconds the hands hold for the minute pinned.
const PINNED = "2026-12-05T10:09:00+01:00"
const CLOCK = { x: 20, y: 20, width: 160, height: 160 }
// 160 wide, 104 high (200 x 130 units): the hours' card at 26..96 x 27..103 units, 0.8 px each.
const FLIP = { x: 200, y: 20, width: 160, height: 104 }
const HOURS_CARD = { x0: 200 + 22, y0: 20 + 23, x1: 200 + 76, y1: 20 + 81 }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function project(screen) {
  return {
    name: "HIL clock",
    screenWidth: screen.width,
    screenHeight: screen.height,
    fonts: [],
    assets: [],
    topics: [],
    hardwareButtons: [],
    settings: { colorDepth: "24bit", exportFormat: "android", gridSize: 10, snapTolerance: 5, snapGrid: "{}", dateLanguage: "de" },
    nextId: 20,
    screens: [
      {
        id: `clock-${RUN}`,
        name: "Clock",
        backgroundColor: "#ffffff",
        objects: [
          { id: "clock", type: "clock", zIndex: 1, ...CLOCK, properties: { style: "modern", showDate: true, showSeconds: false } },
          // A Flip clock beside it where the screen is wide enough: its cards at rest.
          ...(screen.width >= FLIP.x + FLIP.width ? [{ id: "flip", type: "clock", zIndex: 1, ...FLIP, properties: { style: "flip", showDate: false, showSeconds: false } }] : []),
        ],
      },
    ],
  }
}

async function exportBundle(screen) {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.goto(`${DESIGNER_URL}/test-render`, { waitUntil: "domcontentloaded" })
    await page.waitForFunction(() => window.__testRenderReady === true, undefined, { timeout: 90000 })
    return Buffer.from(await page.evaluate((p) => window.__buildAndroidZipForTest(p), project(screen)), "base64")
  } finally {
    await browser.close()
  }
}

async function main() {
  let me
  try {
    me = await phoneApi.phone(BROKER_URL)
  } catch (err) {
    console.warn(`SKIPPED - ${err.message}`)
    process.exit(2)
  }
  const ddf = await phoneDdf()
  if (!ddf.supportedObjectTypes.includes("clock")) {
    console.warn("SKIPPED - this app does not declare clock")
    process.exit(2)
  }
  console.log(`\n=== a clock in the app (phone ${me.deviceId}) ===`)
  const results = []
  const check = (name, ok, detail = "") => {
    results.push(ok)
    console.log(`  ${ok ? "PASS" : "FAIL"} ${name}${detail ? ` - ${detail}` : ""}`)
  }
  const pin = async (set) => (await phoneApi.request(`/api/clock?set=${encodeURIComponent(set)}`, { brokerUrl: BROKER_URL })).json()

  const client = mqtt.connect(BROKER_URL)
  await new Promise((resolve, reject) => {
    client.once("connect", resolve)
    client.once("error", reject)
  })
  await phoneApi.setDisplayOff(0)
  try {
    const status = await deploy(client, BROKER_URL, me.deviceId, await exportBundle(ddf.screen))
    if (status.state !== "applied" && status.state !== "up_to_date") throw new Error(`the phone answered ${status.state}: ${status.error || ""}`)
    await sleep(3000)
    const d = await phoneApi.debug()
    const geometry = {
      density: d.density,
      left: Math.round((d.width - ddf.screen.width * d.density) / 2),
      top: Math.round((d.height - ddf.screen.height * d.density) / 2),
    }
    const read = async (name, points) => {
      await sleep(1500)
      const png = await phoneApi.screenshot()
      fs.mkdirSync(OUT_DIR, { recursive: true })
      fs.writeFileSync(path.join(OUT_DIR, `${name}.png`), png)
      const { data, width } = (await Jimp.read(png)).bitmap
      // The middle of the unit: a unit is `density` pixels of the phone.
      return points.map(([ux, uy]) => {
        const x = Math.round(geometry.left + (ux + 0.5) * geometry.density)
        const y = Math.round(geometry.top + (uy + 0.5) * geometry.density)
        const i = (y * width + x) * 4
        return [data[i], data[i + 1], data[i + 2]]
      })
    }
    const light = (c) => c[0] > 200 && c[1] > 200 && c[2] > 200
    const dark = (c) => c[0] < 40 && c[1] < 40 && c[2] < 40

    const pinned = await pin(`clock=pin:${PINNED}`)
    check("the app takes the pinned time", pinned.has === true, JSON.stringify(pinned))
    const [minute, hour, six] = await read("pinned", [
      [132, 76],
      [80, 86],
      [100, 140],
    ])
    check("the minute hand at nine past", light(minute), `${minute}`)
    check("the hour hand just past ten", light(hour), `${hour}`)
    check("the dial dark at six", dark(six), `${six}`)
    // The date window under the centre: «Sa 5» lights part of it.
    const box = []
    for (let y = 120; y < 134; y += 2) for (let x = 84; x < 116; x += 2) box.push([x, y])
    const lit = (await read("date", box)).filter((c) => c[0] > 110).length
    check("the date in its window", lit > 3, `${lit} of ${box.length} points lit`)

    await pin("clock=none")
    const [noMinute, noHour] = await read("none", [
      [132, 76],
      [80, 86],
    ])
    check("without a time no minute hand", dark(noMinute), `${noMinute}`)
    check("without a time no hour hand", dark(noHour), `${noHour}`)
    const litNone = (await read("none-date", box)).filter((c) => c[0] > 110).length
    check("without a time the date window empty", litNone === 0, `${litNone} points lit`)

    if (ddf.screen.width >= FLIP.x + FLIP.width) {
      const card = []
      for (let y = HOURS_CARD.y0; y < HOURS_CARD.y1; y += 2) for (let x = HOURS_CARD.x0; x < HOURS_CARD.x1; x += 2) card.push([x, y])
      const inked = (cs) => cs.filter(light).length
      const dashes = inked(await read("flip-none", card))
      await pin(`clock=pin:${PINNED}`)
      await sleep(1000) // the flip's 300 ms, and the frame after it
      const ten = inked(await read("flip-pinned", card))
      check("the Flip clock's hours card shows «10» at rest", ten > 20 && ten > dashes * 2, `${ten} points inked, ${dashes} with «--»`)
    } else {
      console.log("  (screen too narrow for the Flip clock beside Modern: not checked)")
    }
  } finally {
    await pin("clock=unpin").catch(() => {})
    client.end()
  }
  const ok = results.every(Boolean)
  console.log(ok ? "PASS - the app's clock where the designer draws it" : "FAIL - the app's clock")
  process.exit(ok ? 0 : 1)
}

main().catch((err) => {
  console.error(`FAILED: ${err.message}`)
  process.exit(1)
})
