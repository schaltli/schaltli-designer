// The device settings in the Android app (docs/2026-11-18-device-settings.md
// decision 14; tasks/device-settings-todo.md A1): from a fresh install's
// state to a broker set through the MQTT page, the Display page saving at
// the tap, the test pattern's fingers and its long press back.
//
//   node -r ./hil/device-auth.js hil/android/settings-main.js
//
// Taps by name: the app tells where each item of the open page lies
// (/api/debug «settings», schaltli-android settings/SettingsUi.kt), as a
// board's hil-ui does. Types through /api/type into the focused field.
//
// Leaves the phone with no project and its broker set again (the one it had
// before): the Android orchestrator deploys its own fixture. The test
// interface stays on throughout - /api/forget keeps it.

const fs = require("fs")
const os = require("os")
const path = require("path")
const phone = require("./phone")

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const result = (ok, what) => {
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
}

const settings = async () => (await phone.debug()).settings || {}
const item = (s, label) => (s.items || []).find((i) => i.label === label)

async function until(what, test, ms = 15_000) {
  const deadline = Date.now() + ms
  let last
  while (Date.now() < deadline) {
    last = await settings().catch(() => null)
    if (last && test(last)) return last
    await sleep(300)
  }
  throw new Error(`${what} - the app said ${JSON.stringify(last)}`)
}

// Waits for the item a moment: a page just opened places its items once it
// has been laid out, a frame or two after it says it is open.
async function tapItem(label) {
  let s = await settings()
  for (let i = 0; i < 25 && !item(s, label); i++) {
    await sleep(200)
    s = await settings()
  }
  const it = item(s, label)
  if (!it) throw new Error(`no «${label}» on the ${s.page} page (${(s.items || []).map((i) => i.label).join(", ")})`)
  await phone.tap(it.x + it.w / 2, it.y + it.h / 2)
}

const type = (text, clear = false) => phone.request("/api/type", { method: "POST", form: { text, clear: clear ? 1 : 0 } })

async function main() {
  try {
    await phone.phone()
  } catch (err) {
    console.warn(`SKIPPED - ${err.message}`)
    process.exit(2)
  }
  const before = await phone.debug()
  if (!before.settings) {
    console.log("FAIL - the app says nothing of its device settings - older than the device-settings build?")
    process.exit(1)
  }
  const broker = before.broker
  const displayOff = before.displayOffSeconds
  const phoneIp = new URL((await phone.phone()).base).hostname
  console.log(`phone ${before.deviceId}, broker ${broker.host}:${broker.port}`)

  try {
    // 1. As freshly installed: no project, no broker.
    await phone.request("/api/forget", { method: "POST" })
    // Waited for until the broker is gone too: a phone left with no project
    // by the last run shows the main page before the forget lands.
    let s = await until(
      "the main page with no project and no broker",
      (x) => x.page === "main" && item(x, "No project yet - build a screen in the designer and deploy it.") && item(x, "MQTT")?.detail === "Not set up",
    )
    result(!!item(s, "Schaltli is running"), "with no project the main page: «Schaltli is running» and how a project gets there")
    result(!!item(s, "Restart") && !item(s, "Close"), "«Restart», no «Close» with no project to go back to")
    result(!!item(s, "Load project from file…"), "«Load project from file…» stays")
    const mqtt = item(s, "MQTT")
    result(mqtt?.detail === "Not set up" && mqtt?.tone === "alarm", `MQTT red «Not set up» (${mqtt?.detail}, ${mqtt?.tone})`)
    const wifi = item(s, "WiFi")
    result(wifi?.tone === "good" && wifi.detail.includes(phoneIp), `WiFi green with the phone's address (${wifi?.detail})`)
    const ti = item(s, "Test interface on")
    result(ti?.tone === "alarm", "the red line «Test interface on» while it is on")

    // 2. A broker that does not answer is not taken (decision 3).
    await tapItem("MQTT")
    await until("the MQTT page", (x) => x.page === "mqtt" && item(x, "Host"))
    await tapItem("Host")
    await sleep(500)
    await type("192.168.1.254", true)
    await tapItem("Save")
    s = await until("an answer to a broker out of reach", (x) => item(x, "message")?.tone === "alarm", 20_000)
    const kept = (await phone.debug()).broker.host === ""
    result(kept && s.page === "mqtt", `a broker out of reach not taken, the page stays: «${item(s, "message").detail}»`)

    // 3. The real one: taken, and the main page says it is connected.
    await tapItem("Host")
    await sleep(500)
    await type(broker.host, true)
    if (broker.port !== 1883) {
      await tapItem("Port")
      await sleep(500)
      await type(String(broker.port), true)
    }
    await tapItem("Save")
    s = await until("the main page, MQTT connected", (x) => x.page === "main" && item(x, "MQTT")?.tone === "good", 30_000)
    result(item(s, "MQTT").detail === `${broker.host}:${broker.port} - connected`, `set through the page: MQTT green «${item(s, "MQTT").detail}»`)

    // 4. Display: saved at the tap; no start screen with no project.
    await tapItem("Display")
    s = await until("the Display page", (x) => x.page === "display" && item(x, "Idle after"))
    const was = item(s, "Idle after").detail
    // With no project no screens: «On wake» is «Last screen» (docs/2026-12-06-night-screen.md).
    result(item(s, "On wake")?.detail === "Last screen", `«On wake» with no project: ${item(s, "On wake")?.detail}`)
    await tapItem("Idle after")
    s = await until("the next choice", (x) => item(x, "Idle after")?.detail !== was)
    const saved = (await phone.debug()).displayOffSeconds
    result(saved !== displayOff, `«Idle after» ${was} -> ${item(s, "Idle after").detail}, saved at the tap (${displayOff} -> ${saved} s)`)
    await tapItem("Back")
    await until("the main page again", (x) => x.page === "main")

    // 5. The test pattern: a finger drawn where it lies, a tap stays, a long press goes back.
    await tapItem("Test pattern")
    await until("the test pattern", (x) => x.page === "test-pattern")
    const at = [Math.round(before.width * 0.3), Math.round(before.height * 0.3)]
    await phone.tap(...at)
    await sleep(800)
    result((await settings()).page === "test-pattern", "a tap on the pattern does not go back")
    const hold = phone.swipe(at[0], at[1], at[0], at[1], 3000)
    await sleep(1000)
    const fingers = (await settings()).fingers || []
    result(fingers.length === 1 && Math.abs(fingers[0][0] - at[0]) <= 2 && Math.abs(fingers[0][1] - at[1]) <= 2, `one finger drawn where it lies: ${JSON.stringify(fingers)} for ${at.join(",")}`)
    fs.writeFileSync(path.join(os.tmpdir(), "android-test-pattern.png"), await phone.screenshot())
    await hold
    s = await until("the main page after the long press", (x) => x.page === "main", 5000)
    result(true, "held 2 s with one finger: back on the main page")
    fs.writeFileSync(path.join(os.tmpdir(), "android-settings-main.png"), await phone.screenshot())
    console.log(`  (pictures: ${path.join(os.tmpdir(), "android-settings-main.png")}, android-test-pattern.png)`)
  } catch (err) {
    failed++
    console.log(`  FAIL ${err.message}`)
  } finally {
    // The phone as it was, but with no project: its broker and display timeout.
    const now = await phone.debug().catch(() => null)
    if (now && (now.broker.host !== broker.host || now.broker.port !== broker.port)) {
      await phone.request("/api/mqtt", { method: "POST", form: { host: broker.host, port: broker.port } }).catch(() => {})
    }
    await phone.setDisplayOff(displayOff).catch(() => {})
  }
  console.log(failed ? `FAIL - ${failed} check(s) failed` : "PASS - the device settings in the app")
  process.exit(failed ? 1 : 0)
}

main().catch((err) => {
  console.log(`FAIL - ${err.message}`)
  process.exit(1)
})
