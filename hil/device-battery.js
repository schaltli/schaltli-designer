#!/usr/bin/env node
// The display's own battery on a board (docs/2026-12-29-device-battery.md,
// device contract 2.18 and §6): the prebuilt «Display battery» fed with
// made-up values through POST /api/battery, so no battery is needed.
//
//   1. each value stands on the glass as in the designer (an icon's
//      edge may round to the next 565 step), and /api/topic-values says it;
//   2. «no battery» takes both values away again, and the icons with them;
//   3. a tap that writes `device/charging` changes nothing;
//   4. neither does a retained value the broker has under the name;
//   5. a listener on `#` hears nothing of `device/…` from the board;
//   6. back to the real battery: the topics say what the board measures. With
//      --built-in (the PaperS3) that is a value, between 3.0 and 4.3 V.
//
//   node hil/device-battery.js --device 192.168.1.122
//   node hil/device-battery.js --device 192.168.1.118 --built-in
//
// Needs the designer dev server and the HIL broker (`npm run hil:broker`).
// Exit 0 pass, 1 fail, 2 the board is not reachable (skipped, loudly).

const fs = require("fs")
const os = require("os")
const path = require("path")
const { execFileSync } = require("child_process")
const JSZip = require("jszip")
const mqtt = require("mqtt")
const { chromium } = require("playwright")
const { Jimp } = require("jimp")
const { comparePixels } = require("./report-template")
const { loadDdf } = require("./conformance/ddf")
const { buildProject } = require("./conformance/build-project")
const { deviceTag } = require("./device-tag")

const DESIGNER_URL = process.env.DESIGNER_URL || "http://localhost:3000"
const BROKER_URL = process.env.HIL_BROKER_URL || "mqtt://localhost:1883"
const OUT_DIR = path.join(__dirname, "device-battery-report", deviceTag())
const RUN = `${deviceTag()}-${Date.now().toString(36)}`
const BATTERY = "device/battery"
const CHARGING = "device/charging"
// What this script itself puts on the broker under the name. Marked, since
// another lane's listener hears it too.
const OWN = "hil-"

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function parseArgs(argv) {
  const args = { device: null, builtIn: false }
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--device") args.device = argv[++i]
    if (argv[i] === "--built-in") args.builtIn = true
  }
  return args
}

async function get(url, timeoutMs = 10000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
  return { status: res.status, body: await res.text() }
}

function places(ddf) {
  const { width: w, height: h } = ddf.screen
  return {
    prebuilt: { x: Math.round(w * 0.3), y: Math.round(h * 0.15), iconSize: Math.round(Math.min(w, h) * 0.16) },
    group: { x: Math.round(w * 0.2), y: Math.round(h * 0.55), width: Math.round(w * 0.6), height: Math.round(h * 0.2) },
  }
}

function batteryProject(ddf) {
  const { project } = buildProject(ddf, { topicPrefix: `hil-battery-${RUN}` })
  const font = [...ddf.fonts].sort((a, b) => (a.size || 0) - (b.size || 0))[Math.floor(ddf.fonts.length * 0.4)]
  project.name = "HIL display battery"
  project.fonts = ddf.fonts
  project.assets = []
  project.combinedTopics = []
  project.topics = [
    { id: "bat", topic: BATTERY, type: "numeric", examples: ["80"], device: true },
    { id: "chg", topic: CHARGING, type: "text", examples: ["true"], device: true },
  ]
  project.screens = [
    {
      id: `battery-${RUN}`,
      name: "Battery",
      backgroundColor: "#ffffff",
      objects: [
        {
          id: "group",
          type: "button-group",
          zIndex: 1,
          ...places(ddf).group,
          properties: {
            topic: CHARGING,
            writeTopic: CHARGING,
            fontId: font.id,
            states: [
              { id: "st-t", label: "Yes", readValue: "true", writeValue: "true", showAsOn: true },
              { id: "st-f", label: "No", readValue: "false", writeValue: "false", showAsOn: false },
            ],
          },
        },
      ],
    },
  ]
  return project
}

async function main() {
  const { device, builtIn } = parseArgs(process.argv)
  if (!device) {
    console.error("usage: node hil/device-battery.js --device <ip> [--built-in]")
    process.exit(1)
  }
  const base = `http://${device}`
  try {
    if ((await get(`${base}/api/debug`, 4000)).status !== 200) throw new Error("no 200")
  } catch {
    console.warn(`SKIPPED - no board reachable at ${base}/api/debug`)
    process.exit(2)
  }
  fs.rmSync(OUT_DIR, { recursive: true, force: true })
  fs.mkdirSync(OUT_DIR, { recursive: true })

  let failures = 0
  const check = (name, ok, detail = "") => {
    if (!ok) failures++
    console.log(`  ${ok ? "PASS" : "FAIL"} ${name}${detail ? ` - ${detail}` : ""}`)
  }

  const ddf = await loadDdf(device)
  const eink = /papers3/i.test(ddf.deviceId || "")
  const listed = (ddf.raw?.deviceTopics ?? []).map((t) => t.topic)
  check("the device's DDF lists both topics", listed.includes(BATTERY) && listed.includes(CHARGING), listed.join(", ") || "none")

  const client = mqtt.connect(BROKER_URL)
  await new Promise((resolve, reject) => {
    client.once("connect", resolve)
    client.once("error", reject)
    setTimeout(() => reject(new Error(`no broker at ${BROKER_URL}`)), 10000)
  })
  const heard = []
  client.on("message", (topic, payload) => {
    const said = payload.toString()
    if (topic.startsWith("device/") && said !== "" && !said.startsWith(OWN)) heard.push(`${topic} ${said}`)
  })
  await new Promise((resolve) => client.subscribe("#", resolve))
  const retain = (topic, value) => new Promise((resolve) => client.publish(topic, value, { retain: true, qos: 1 }, resolve))

  const pretend = async (query) => {
    const r = await fetch(`${base}/api/battery?${query}`, { method: "POST", signal: AbortSignal.timeout(5000) })
    const said = await r.json()
    if (!said.success) throw new Error(`/api/battery?${query}: ${said.message}`)
  }
  const values = async () => {
    const got = JSON.parse((await get(`${base}/api/topic-values?topics=${BATTERY},${CHARGING}`)).body)
    return [got[BATTERY] ?? "", got[CHARGING] ?? ""].join(" ").trim()
  }
  const becomes = async (want, ms = 8000) => {
    const until = Date.now() + ms
    let got = "?"
    while (Date.now() < until) {
      got = await values().catch(() => "?")
      if (got === want) break
      await sleep(200)
    }
    return got
  }

  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    page.on("pageerror", (e) => console.error("[page error]", e.message))
    await page.goto(`${DESIGNER_URL}/test-render`, { waitUntil: "domcontentloaded" })
    await page.waitForFunction(() => window.__testRenderReady === true, undefined, { timeout: 90000 })
    const { prebuilt, group } = places(ddf)
    const placed = await page.evaluate(
      (req) => window.__openProjectForTest(window.__withBatteryPrebuiltForTest(req)),
      { project: batteryProject(ddf), ...prebuilt },
    )
    const zipPath = path.join(os.tmpdir(), `hil-device-battery-${deviceTag()}.zip`)
    const zip = Buffer.from(await page.evaluate((p) => window.__buildDeviceZipForTest(p), placed), "base64")
    fs.writeFileSync(zipPath, zip)
    // The picture held against is drawn from what the board got, its theme's
    // colours worked out; only the fonts and icons come from before.
    const exported = JSON.parse(await (await JSZip.loadAsync(zip)).file("project.json").async("string"))
    const project = { ...placed, screens: exported.screens }
    try {
      execFileSync("curl", ["-s", "--show-error", "-m", "25", "-F", `file=@${zipPath}`, ddf.testInterface.uploadUrl])
    } catch (err) {
      if (err.status === 6 || err.status === 7) throw new Error(`the upload never reached ${ddf.testInterface.uploadUrl}`)
    }
    const deadline = Date.now() + 180000
    for (;;) {
      try {
        if ((await get(`${base}/api/device-settings`, 5000)).body.includes(`battery-${RUN}`)) break
      } catch {}
      if (Date.now() > deadline) throw new Error("the board did not come back with the installed project within 180 s")
      await sleep(2000)
    }
    await sleep(2000)

    let shots = 0
    const compare = async (name, [battery, charging]) => {
      await sleep(eink ? 3000 : 1000)
      const devicePath = path.join(OUT_DIR, `device-${++shots}.bmp`)
      const expectedPath = path.join(OUT_DIR, `expected-${shots}.png`)
      fs.writeFileSync(devicePath, Buffer.from(await (await fetch(`${base}/snapshot.bmp`, { signal: AbortSignal.timeout(45000) })).arrayBuffer()))
      const dataUrl = await page.evaluate((req) => window.__renderScreenForTest(req), {
        quantize: ddf.testInterface.snapshotQuantize || "rgb565",
        pullTabs: ddf.pullTabs,
        project,
        screenIndex: 0,
        topicOverrides: { [BATTERY]: battery, [CHARGING]: charging },
      })
      fs.writeFileSync(expectedPath, Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ""), "base64"))
      const [a, b] = await Promise.all([Jimp.read(devicePath), Jimp.read(expectedPath)])
      const { dimensionMismatch, realPixels, quantisationPixels } = comparePixels(a, b)
      check(`${name}: as in the designer`, !dimensionMismatch && realPixels === 0, dimensionMismatch ? "dimension mismatch" : `${realPixels} px differ, ${quantisationPixels} by one 565 step`)
      return b
    }
    const step = async (name, query, want) => {
      await pretend(query)
      const got = await becomes(want.join(" ").trim())
      check(`${name}: the board says «${want.join(" ").trim()}»`, got === want.join(" ").trim(), `«${got}»`)
      return compare(name, want)
    }

    const half = await step("3.83 V", "volts=3.83", ["50", "false"])
    const charging = await step("4.05 V on the cable", "volts=4.05&charging=1", ["90", "true"])
    await step("3.45 V, nearly empty", "volts=3.45", ["5", "false"])
    const none = await step("no battery", "volts=", ["", ""])
    // The pictures held against have to differ, or 0 px proves nothing.
    check("the designer's own pictures differ", comparePixels(half, charging).realPixels > 0 && comparePixels(half, none).realPixels > 0)

    await step("a battery again", "volts=3.83", ["50", "false"])
    const touch = (down) => fetch(`${base}/api/touch?x=${Math.round(group.x + group.width * 0.25)}&y=${Math.round(group.y + group.height / 2)}&down=${down}`, { method: "POST", signal: AbortSignal.timeout(5000) })
    // The first only wakes a dark panel.
    for (let i = 0; i < 2; i++) {
      await touch(1)
      await sleep(eink ? 1200 : 80)
      await touch(0)
      await sleep(eink ? 3000 : 1000)
    }
    check("a tap that writes the topic changes nothing", (await values()) === "50 false", `«${await values()}»`)

    await retain(BATTERY, `${OWN}12`)
    await retain(CHARGING, `${OWN}true`)
    await sleep(2000)
    check("neither does the broker's topic of that name", (await values()) === "50 false", `«${await values()}»`)

    await pretend("measured=1")
    await sleep(builtIn ? 2000 : 500)
    const line = /battery: (.*?)(?:, measured «|$)/m.exec((await get(`${base}/api/debug`)).body)?.[1] ?? "(no line)"
    const m = /^Display battery: ([\d.]+) V, (\d+) %(, charging)?$/.exec(line)
    const want = m ? `${m[2]} ${m[3] ? "true" : "false"}` : ""
    const got = await becomes(want, 5000)
    check("the real battery again: the topics say what is measured", got === want, `«${got}», ${line}`)
    if (builtIn) check("it is between 3.0 and 4.3 V", m && Number(m[1]) >= 3.0 && Number(m[1]) <= 4.3, line)
    check("nothing of device/… came from the board", heard.length === 0, heard.join(", "))
  } finally {
    await pretend("measured=1").catch(() => {})
    await retain(BATTERY, "").catch(() => {})
    await retain(CHARGING, "").catch(() => {})
    await browser.close()
    client.end()
  }

  if (failures > 0) {
    console.error(`FAIL - ${failures} check(s); pictures in ${path.relative(process.cwd(), OUT_DIR)}`)
    process.exit(1)
  }
  console.log("PASS - the display's battery")
}

main().catch((err) => {
  console.error(`FAIL - ${err.message}`)
  process.exit(1)
})
