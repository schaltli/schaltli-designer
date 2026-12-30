#!/usr/bin/env node
// The phone's own battery in the app (docs/2026-12-29-device-battery.md,
// device contract §2.18 and §6): what hil/device-battery.js checks on a board.
//
//   1. the app's DDF lists both topics;
//   2. the prebuilt «Display battery» shows made-up values (POST /api/battery)
//      as the designer draws them, and nothing with no battery;
//   3. a value the broker has retained under the name changes nothing, and a
//      listener on `#` hears nothing of `device/…` from the app;
//   4. back to the real battery: the topics say the system's own number,
//      `dumpsys battery`'s where the phone is on the cable.
//
// The pictures are held against each other by how much of each icon's place
// is inked, not pixel for pixel (orchestrator.js says why a phone is measured
// so): a level is a different amount of ink, a missing bolt is none.
//
// Run: node -r ./hil/device-auth.js hil/android/battery.js
// Needs the dev server, the HIL broker and the app with its test interface on.
// Exit 0 pass, 1 fail, 2 skipped.
const fs = require("fs")
const path = require("path")
const { execFileSync } = require("child_process")
const JSZip = require("jszip")
const mqtt = require("mqtt")
const { chromium } = require("playwright")
const { Jimp } = require("jimp")
const phoneApi = require("./phone")
const { deviceDdf } = require("../device-mqtt")
const { phoneDdf } = require("./ddf-fonts")
const { deploy } = require("./bundle-deploy")

const DESIGNER_URL = process.env.DESIGNER_URL || "http://localhost:3000"
const BROKER_URL = process.env.HIL_MQTT_URL || process.env.HIL_BROKER_URL || "mqtt://localhost:1883"
const ADB = process.env.ANDROID_ADB_PATH || path.join(process.env.LOCALAPPDATA || "", "Android", "Sdk", "platform-tools", "adb.exe")
const RUN = Date.now().toString(36)
const OUT_DIR = path.join(__dirname, "report", "battery")
const BATTERY = "device/battery"
const CHARGING = "device/charging"
// What this script itself puts on the broker, for other lanes' listeners.
const OWN = "hil-"
const ICON = 64

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function project(screen) {
  return {
    name: "HIL display battery",
    screenWidth: screen.width,
    screenHeight: screen.height,
    fonts: [],
    assets: [],
    topics: [
      { id: "bat", topic: BATTERY, type: "numeric", examples: ["80"], device: true },
      { id: "chg", topic: CHARGING, type: "text", examples: ["true"], device: true },
    ],
    hardwareButtons: [],
    settings: { colorDepth: "24bit", exportFormat: "android", gridSize: 10, snapTolerance: 5, snapGrid: "{}" },
    nextId: 20,
    screens: [{ id: `battery-${RUN}`, name: "Battery", backgroundColor: "#ffffff", objects: [] }],
  }
}

// The battery as the system has it, over the cable; null without one.
function systemBattery() {
  try {
    const said = execFileSync(ADB, ["shell", "dumpsys", "battery"], { encoding: "utf8", timeout: 10000 })
    const of = (k) => new RegExp(`^\\s*${k}: (\\S+)`, "m").exec(said)?.[1]
    if (of("present") !== "true") return { value: "" }
    return { value: `${Math.floor((Number(of("level")) * 100) / Number(of("scale")))} ${of("status") === "2"}` }
  } catch {
    return null
  }
}

// The share of dark pixels in a box given in units, `scale` pixels each.
async function ink(png, box, scale, left = 0, top = 0) {
  const { data, width } = (await Jimp.read(png)).bitmap
  let dark = 0
  let all = 0
  for (let y = Math.round(top + box.y * scale); y < top + (box.y + box.height) * scale; y++)
    for (let x = Math.round(left + box.x * scale); x < left + (box.x + box.width) * scale; x++) {
      all++
      if (data[(y * width + x) * 4] < 128) dark++
    }
  return dark / all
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
  console.log(`\n=== the phone's battery in the app (phone ${me.deviceId}) ===`)
  const results = []
  const check = (name, ok, detail = "") => {
    results.push(ok)
    console.log(`  ${ok ? "PASS" : "FAIL"} ${name}${detail ? ` - ${detail}` : ""}`)
  }
  const listed = ((await rawDdf(me.deviceId)).deviceTopics ?? []).map((t) => t.topic)
  check("the app's DDF lists both topics", listed.includes(BATTERY) && listed.includes(CHARGING), listed.join(", ") || "none")

  const client = mqtt.connect(BROKER_URL)
  await new Promise((resolve, reject) => {
    client.once("connect", resolve)
    client.once("error", reject)
  })
  const heard = []
  client.on("message", (topic, payload) => {
    const said = payload.toString()
    if (topic.startsWith("device/") && said !== "" && !said.startsWith(OWN)) heard.push(`${topic} ${said}`)
  })
  await new Promise((resolve) => client.subscribe("#", resolve))
  const retain = (topic, value) => new Promise((resolve) => client.publish(topic, value, { retain: true, qos: 1 }, resolve))

  const pretend = (form) => phoneApi.request("/api/battery", { method: "POST", form, brokerUrl: BROKER_URL })
  const values = async () => {
    const t = (await phoneApi.debug()).battery?.topics ?? {}
    return [t[BATTERY] ?? "", t[CHARGING] ?? ""].join(" ").trim()
  }
  const becomes = async (want) => {
    let got = "?"
    for (const until = Date.now() + 8000; Date.now() < until; await sleep(200)) if ((got = await values()) === want) break
    return got
  }

  const before = await phoneApi.debug()
  await phoneApi.setDisplayOff(0)
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.goto(`${DESIGNER_URL}/test-render`, { waitUntil: "domcontentloaded" })
    await page.waitForFunction(() => window.__testRenderReady === true, undefined, { timeout: 90000 })
    const placed = await page.evaluate((req) => window.__openProjectForTest(window.__withBatteryPrebuiltForTest(req)), {
      project: project(ddf.screen),
      x: 60,
      y: 60,
      iconSize: ICON,
    })
    const [level, bolt] = placed.screens[0].objects.flatMap((o) => (o.children ?? []).map((c) => ({ x: o.x + c.x, y: o.y + c.y, width: c.width, height: c.height })))
    const zip = Buffer.from(await page.evaluate((p) => window.__buildAndroidZipForTest(p), placed), "base64")
    const exported = JSON.parse(await (await JSZip.loadAsync(zip)).file(/(^|\/)project\.json$/)[0].async("string"))
    const status = await deploy(client, BROKER_URL, me.deviceId, zip)
    if (status.state !== "applied" && status.state !== "up_to_date") throw new Error(`the phone answered ${status.state}: ${status.error || ""}`)
    await sleep(3000)
    const d = await phoneApi.debug()
    const left = Math.round((d.width - ddf.screen.width * d.density) / 2)
    const top = Math.round((d.height - ddf.screen.height * d.density) / 2)
    fs.rmSync(OUT_DIR, { recursive: true, force: true })
    fs.mkdirSync(OUT_DIR, { recursive: true })

    const seen = []
    const step = async (name, form, [battery, charging]) => {
      await pretend(form)
      const want = `${battery} ${charging}`.trim()
      const got = await becomes(want)
      check(`${name}: the app says «${want}»`, got === want, `«${got}»`)
      await sleep(1000)
      const png = await phoneApi.screenshot()
      const dataUrl = await page.evaluate((req) => window.__renderScreenForTest(req), {
        // What the app got: its theme's colours worked out.
        project: { ...placed, screens: exported.screens },
        screenIndex: 0,
        scale: 3,
        topicOverrides: { [BATTERY]: battery, [CHARGING]: charging },
      })
      const wanted = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ""), "base64")
      const n = seen.length + 1
      fs.writeFileSync(path.join(OUT_DIR, `${n}-phone.png`), png)
      fs.writeFileSync(path.join(OUT_DIR, `${n}-designer.png`), wanted)
      const app = [await ink(png, level, d.density, left, top), await ink(png, bolt, d.density, left, top)]
      const designer = [await ink(wanted, level, 3), await ink(wanted, bolt, 3)]
      const pct = (a) => a.map((v) => `${(v * 100).toFixed(1)} %`).join(" and ")
      check(`${name}: icon and bolt as the designer draws them`, app.every((v, i) => Math.abs(v - designer[i]) < 0.015), `${pct(app)} inked, the designer ${pct(designer)}`)
      seen.push(designer)
    }
    await step("57 %", { percent: 57 }, ["57", "false"])
    await step("93 % on the cable", { percent: 93, charging: 1 }, ["93", "true"])
    await step("4 %", { percent: 4 }, ["4", "false"])
    await step("no battery", { percent: "" }, ["", ""])
    // Four different pictures, or the comparison proves nothing.
    const gaps = seen.flatMap((a, i) => seen.slice(i + 1).map((b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]))))
    check("the designer's own pictures differ by more than that", Math.min(...gaps) > 0.03, `least ${(Math.min(...gaps) * 100).toFixed(1)} %`)

    await step("a battery again", { percent: 57 }, ["57", "false"])
    await retain(BATTERY, `${OWN}12`)
    await retain(CHARGING, `${OWN}true`)
    await sleep(2000)
    check("the broker's topic of that name changes nothing", (await values()) === "57 false", `«${await values()}»`)

    await pretend({ measured: 1 })
    await sleep(500)
    const own = (await phoneApi.debug()).battery
    const mine = own.percent == null ? "" : `${own.percent} ${own.charging}`
    check("the real battery again: the topics say what is measured", !own.madeUp && (await becomes(mine)) === mine, `«${mine}»`)
    const system = systemBattery()
    if (system) check("the system says the same", system.value === mine, `«${system.value}»`)
    else console.log("  (no phone on the cable: the system not asked)")
    check("nothing of device/… came from the app", heard.length === 0, heard.join(", "))
  } finally {
    await pretend({ measured: 1 }).catch(() => {})
    await phoneApi.setDisplayOff(before.displayOffSeconds).catch(() => {})
    await retain(BATTERY, "").catch(() => {})
    await retain(CHARGING, "").catch(() => {})
    await browser.close()
    client.end()
  }
  const ok = results.every(Boolean)
  console.log(ok ? "PASS - the phone's battery" : "FAIL - the phone's battery")
  process.exit(ok ? 0 : 1)
}

async function rawDdf(deviceId) {
  const zip = await JSZip.loadAsync(await deviceDdf(deviceId, BROKER_URL))
  return JSON.parse(await zip.file("device.json").async("string"))
}

main().catch((err) => {
  console.error(`FAILED: ${err.message}`)
  process.exit(1)
})
