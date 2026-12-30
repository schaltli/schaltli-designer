// What the Android app refuses and how it goes dark, on the phone on the cable
// (2026-10-10, tester Arno's report - schaltli-android#3 and #5):
//
//   1. a board's export sent to the phone is refused, saying what it is for,
//      and the project on the phone stays; and an Android bundle made for
//      another phone is installed (the app says so with a toast, which this
//      cannot read - the deploy-status "applied" is what it can);
//   2. the display goes dark after its timeout with the backlight off - the
//      window's brightness override at the device's floor, not a dimmed
//      glow - and a touch brings it back;
//   3. a caller of the test interface that hangs up before its answer is
//      there does not end the app (2026-12-30).
//
// Not covered here: the address in the announcement after a WiFi change
// (schaltli-android#6) - Android lets no computer switch a phone's WiFi.
//
// Run: node hil/android/app-guards.js (the phone with its test interface on)
// Needs the broker (npm run hil:broker) the phone is set to, the app running.
// Exit 0 pass, 1 fail, 2 no phone.
const fs = require("fs")
const path = require("path")
const net = require("net")
const mqtt = require("mqtt")
// The phone through the app's test interface, not adb (phone.js, #70).
const phoneApi = require("./phone")
const JSZip = require("jszip")

const MQTT_URL = process.env.HIL_MQTT_URL || "mqtt://localhost:1883"
const FIXTURE = path.join(__dirname, "fixtures", "comprehensive-test.zip")

const arg = (flag) => {
  const i = process.argv.indexOf(flag)
  return i > 0 ? process.argv[i + 1] : null
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const bundles = require("./bundle-deploy")
const findPhone = bundles.findPhone
const deploy = (client, _serial, instanceId, bytes) => bundles.deploy(client, MQTT_URL, instanceId, bytes)

// What the app's window asks of the backlight: 0 off (ScreenSleep's dark),
// -1 the system's own (/api/debug, screenBrightness).
async function brightnessOverride(serial) {
  const value = (await phoneApi.debug()).screenBrightness
  return typeof value === "number" ? value : null
}

async function main() {
  const serial = arg("--device")
  try {
    await phoneApi.phone(MQTT_URL)
  } catch (err) {
    console.warn(`SKIPPED - ${err.message}`)
    process.exit(2)
  }
  const client = mqtt.connect(MQTT_URL, { connectTimeout: 5000, reconnectPeriod: 0 })
  await new Promise((resolve, reject) => {
    client.once("connect", resolve)
    client.once("error", reject)
  })
  const failures = []
  const check = (ok, what) => {
    console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
    if (!ok) failures.push(what)
  }
  let displayOffBefore = "0"
  try {
    const phone = await findPhone(client)
    if (!phone) {
      console.warn(`SKIPPED - no Android phone online on ${MQTT_URL}`)
      process.exit(2)
    }
    console.log(`phone ${phone.instanceId} (${phone.hello.name}, app ${phone.hello.firmwareVersion})`)

    // 1. A board's export: refused, naming what it is for.
    const fixture = await JSZip.loadAsync(fs.readFileSync(FIXTURE))
    const project = JSON.parse(await fixture.file("project.json").async("string"))
    const board = new JSZip()
    const { platform, ...boardProject } = project
    board.file("project.json", JSON.stringify({ ...boardProject, deviceId: "waveshare-touch-lcd-4v3b" }))
    const refused = await deploy(client, serial, phone.instanceId, await board.generateAsync({ type: "nodebuffer" }))
    check(refused.state === "error", `1. a board's export is refused (state ${refused.state})`)
    check(/exported for "waveshare-touch-lcd-4v3b", not for this phone/.test(refused.error || ""), `   saying what it is for: "${refused.error || ""}"`)

    // ... and an Android bundle made for another phone is installed.
    fixture.file("project.json", JSON.stringify({ ...project, deviceId: "android-someoneelse", deviceName: "Another Phone" }))
    const other = await deploy(client, serial, phone.instanceId, await fixture.generateAsync({ type: "nodebuffer" }))
    check(other.state === "applied", `   a bundle made for another phone is installed (state ${other.state})`)

    // 2. Dark after the timeout, the backlight off; a touch brings it back.
    displayOffBefore = String((await phoneApi.debug()).displayOffSeconds ?? 0)
    await phoneApi.setDisplayOff(3)
    let dark = null
    for (let i = 0; i < 10 && dark === null; i++) {
      await sleep(1000)
      const value = await brightnessOverride(serial)
      if (value !== null && value >= 0) dark = value
    }
    // The window asks for the backlight off: 0, which the phone turns into
    // its own floor (4 on the P20, as dumpsys said it until 2026-10-14).
    check(dark !== null && dark === 0, `2. dark after 3 s, the window asking for the backlight off (screenBrightness ${dark})`)
    const size = await phoneApi.debug()
    await phoneApi.tap(size.width / 2, size.height * 0.9)
    await sleep(800)
    check((await brightnessOverride(serial)) === -1, "   a touch brings the brightness back")

    // 3. A caller of the test interface that hangs up before its answer is
    // there: the app stays. Until 2026-12-30 that ended the whole app.
    const { base } = await phoneApi.phone(MQTT_URL)
    const { hostname, port } = new URL(base)
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => {
        const socket = net.connect(Number(port), hostname, () => {
          const pw = encodeURIComponent(process.env.HIL_PASSWORD || "")
          socket.write(`GET /${i % 2 ? "api/debug" : "snapshot.png"}?pw=${pw} HTTP/1.1\r\nHost: phone\r\n\r\n`, () => socket.resetAndDestroy())
        })
        socket.on("error", () => {})
        socket.once("close", resolve)
      })
      await sleep(700)
    }
    const alive = await phoneApi.debug().then(() => true, () => false)
    check(alive, "3. six callers hung up before their answer: the app is still there")
  } finally {
    await phoneApi.setDisplayOff(Number(displayOffBefore)).catch(() => {})
    client.end(true)
  }
  if (failures.length) {
    console.error(`\nFAIL - ${failures.length} check(s)`)
    process.exit(1)
  }
  console.log("\nPASS - the app refuses a board's export and goes dark with the backlight off")
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
