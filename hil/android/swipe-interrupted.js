#!/usr/bin/env node
// A screen that changes under a finger swiping it: here the installation goes
// from light to dark in the middle of the swipe. The app then starts to watch
// for gestures afresh, and what the finger had pulled in has to go back -
// until 2026-12-30 it stayed where it was, half over the screen, over the
// next project too, until somebody swiped again (seen when a board's check
// beside the phone's switched the theme on the same broker).
//
//   1. a swipe left alone goes to the second screen, and back
//   2. a swipe across which the theme changes ends with one screen, whole,
//      in the new variant
//   3. the next swipe works
//
// Run: node -r ./hil/device-auth.js hil/android/swipe-interrupted.js
// Needs the dev server, the HIL broker and the app with its test interface on.
// Exit 0 pass, 1 fail, 2 skipped.
const mqtt = require("mqtt")
const { chromium } = require("playwright")
const { Jimp } = require("jimp")
const phoneApi = require("./phone")
const { phoneDdf } = require("./ddf-fonts")
const { deploy } = require("./bundle-deploy")

const DESIGNER_URL = process.env.DESIGNER_URL || "http://localhost:3000"
const BROKER_URL = process.env.HIL_MQTT_URL || process.env.HIL_BROKER_URL || "mqtt://localhost:1883"
const THEME = "schaltli/state/theme"
const RUN = Date.now().toString(36)
// Long enough to look at the glass while the finger is still on it.
const SWIPE_MS = 4000

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// The first screen is in the theme's colour, light and dark; the second red.
const project = (screen) => ({
  name: "HIL swipe interrupted",
  screenWidth: screen.width,
  screenHeight: screen.height,
  fonts: [],
  assets: [],
  topics: [],
  hardwareButtons: ["swipe-left", "swipe-right"].map((id) => ({ id, name: id })),
  settings: { colorDepth: "24bit", exportFormat: "android", gridSize: 10, snapTolerance: 5, snapGrid: "{}" },
  nextId: 20,
  screens: [
    { id: `one-${RUN}`, name: "One", backgroundColor: "surface", buttonActions: { "swipe-left": { type: "next-screen" } }, objects: [] },
    { id: `two-${RUN}`, name: "Two", backgroundColor: "#d00000", buttonActions: { "swipe-right": { type: "previous-screen" } }, objects: [] },
  ],
})

async function main() {
  let me
  try {
    me = await phoneApi.phone(BROKER_URL)
  } catch (err) {
    console.warn(`SKIPPED - ${err.message}`)
    process.exit(2)
  }
  const ddf = await phoneDdf()
  console.log(`\n=== a screen that changes under a swipe (phone ${me.deviceId}) ===`)
  const results = []
  const check = (name, ok, detail = "") => {
    results.push(ok)
    console.log(`  ${ok ? "PASS" : "FAIL"} ${name}${detail ? ` - ${detail}` : ""}`)
  }
  const client = mqtt.connect(BROKER_URL)
  await new Promise((resolve, reject) => {
    client.once("connect", resolve)
    client.once("error", reject)
  })
  // What the broker keeps of the theme, put back at the end.
  let kept = ""
  client.on("message", (topic, payload) => {
    if (topic === THEME && kept === "") kept = payload.toString()
  })
  await new Promise((resolve) => client.subscribe(THEME, resolve))
  await sleep(500)
  client.unsubscribe(THEME)
  const theme = (value) => new Promise((resolve) => client.publish(THEME, value, { retain: true, qos: 1 }, resolve))

  const before = await phoneApi.debug()
  await phoneApi.setDisplayOff(0)
  try {
    await theme("light")
    const browser = await chromium.launch()
    let zip
    try {
      const page = await browser.newPage()
      await page.goto(`${DESIGNER_URL}/test-render`, { waitUntil: "domcontentloaded" })
      await page.waitForFunction(() => window.__testRenderReady === true, undefined, { timeout: 90000 })
      zip = Buffer.from(await page.evaluate((p) => window.__buildAndroidZipForTest(p), project(ddf.screen)), "base64")
    } finally {
      await browser.close()
    }
    const status = await deploy(client, BROKER_URL, me.deviceId, zip)
    if (status.state !== "applied" && status.state !== "up_to_date") throw new Error(`the phone answered ${status.state}: ${status.error || ""}`)
    await sleep(3000)

    // Five places across the glass, at a height with no pull tab: one colour, or two screens.
    const look = async () => {
      const { data, width, height } = (await Jimp.read(await phoneApi.screenshot())).bitmap
      const y = Math.round(height * 0.3)
      return [0.04, 0.25, 0.5, 0.75, 0.96].map((f) => {
        const i = (y * width + Math.round(f * width)) * 4
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
        return r > 150 && g < 60 ? "red" : r + g + b > 600 ? "light" : r + g + b < 200 ? "dark" : `${r},${g},${b}`
      })
    }
    const all = (seen, colour) => seen.every((c) => c === colour)
    const { width, height } = before
    const y = height * 0.6
    const left = (ms) => phoneApi.swipe(width * 0.9, y, width * 0.2, y, ms)
    const right = (ms) => phoneApi.swipe(width * 0.1, y, width * 0.8, y, ms)
    const shows = async (name, colour) => {
      await sleep(1200)
      const seen = await look()
      check(name, all(seen, colour), seen.join(" "))
    }

    await shows("the first screen, light", "light")
    await left(400)
    await shows("a swipe goes to the second", "red")
    await right(400)
    await shows("and back", "light")

    for (const [i, variant] of ["dark", "light", "dark"].entries()) {
      const swiping = left(SWIPE_MS)
      // Only once two screens stand on the glass: a change before the picture
      // follows the finger interrupts nothing.
      const until = Date.now() + SWIPE_MS * 0.7
      let during = await look()
      while (!(during.includes("red") && new Set(during).size > 1) && Date.now() < until) during = await look()
      check(`${i + 1}. the picture follows the finger`, during.includes("red") && new Set(during).size > 1, during.join(" "))
      await theme(variant)
      await swiping
      await shows(`${i + 1}. ${variant} in the middle of a swipe: one screen, whole`, variant)
    }
    await left(400)
    await shows("the next swipe goes to the second", "red")
  } finally {
    await theme(kept).catch(() => {})
    await phoneApi.setDisplayOff(before.displayOffSeconds).catch(() => {})
    client.end()
  }
  const ok = results.every(Boolean)
  console.log(ok ? "PASS - a swipe interrupted leaves one screen" : "FAIL - a swipe interrupted")
  process.exit(ok ? 0 : 1)
}

main().catch((err) => {
  console.error(`FAILED: ${err.message}`)
  process.exit(1)
})
