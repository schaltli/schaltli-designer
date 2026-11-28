// The device settings opened from a project in the Android app
// (docs/2026-11-18-device-settings.md decisions 6 to 8; tasks/device-
// settings-todo.md A2): the button asks for the PIN, three wrong lock it for
// a minute that closing the pad does not end, the right one opens them; the
// hold does nothing in a project with the button; the old id opens them too,
// and a project without a PIN takes the PIN away; with no button the hold
// opens them.
//
//   node -r ./hil/device-auth.js hil/android/settings-open.js
//
// Deploys three cut-down versions of the Android fixture (one screen, its
// button given the action) over MQTT; the Android HIL run after it deploys
// its own fixture again. About two minutes, one of them the lock.

const fs = require("fs")
const path = require("path")
const mqtt = require("mqtt")
const JSZip = require("jszip")
const phone = require("./phone")
const { findPhone, deploy } = require("./bundle-deploy")

const MQTT_URL = process.env.HIL_MQTT_URL || "mqtt://localhost:1883"
const FIXTURE = path.join(__dirname, "fixtures", "comprehensive-test.zip")
const PIN = "4711"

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

async function tapItem(label) {
  let s = await settings()
  for (let i = 0; i < 25 && !item(s, label); i++) {
    await sleep(200)
    s = await settings()
  }
  const it = item(s, label)
  if (!it) throw new Error(`no «${label}» on the ${s.page} page`)
  await phone.tap(it.x + it.w / 2, it.y + it.h / 2)
  await sleep(150)
}

async function typePin(digits) {
  for (const d of digits) await tapItem(d)
  await tapItem("OK")
}

// The fixture cut to its «Ring» screen, whose button gets `action`.
async function bundle(fixture, project, action, pin) {
  const screen = project.screens.find((s) => s.id === "screen-2")
  const objects = screen.objects.map((o) => (o.id === "s2-button" ? { ...o, properties: { ...o.properties, action } } : o))
  const cut = { ...project, screens: [{ ...screen, objects }], mainRow: ["screen-2"], navigators: undefined }
  if (pin) cut.settingsPin = pin
  else delete cut.settingsPin
  fixture.file("project.json", JSON.stringify(cut))
  return fixture.generateAsync({ type: "nodebuffer" })
}

async function main() {
  try {
    await phone.phone(MQTT_URL)
  } catch (err) {
    console.warn(`SKIPPED - ${err.message}`)
    process.exit(2)
  }
  const client = mqtt.connect(MQTT_URL, { connectTimeout: 5000, reconnectPeriod: 0 })
  await new Promise((resolve, reject) => {
    client.once("connect", resolve)
    client.once("error", reject)
  })
  try {
    const found = await findPhone(client)
    if (!found) {
      console.warn(`SKIPPED - no Android phone online on ${MQTT_URL}`)
      process.exit(2)
    }
    const fixture = await JSZip.loadAsync(fs.readFileSync(FIXTURE))
    const project = JSON.parse(await fixture.file("project.json").async("string"))
    const d = await phone.debug()
    // Project units to window pixels: the project spans the window's width,
    // centred in its height (the P20's window is 2240 high, the project 2037).
    const scale = d.width / project.screenWidth
    const top = (d.height - project.screenHeight * scale) / 2
    const button = project.screens.find((s) => s.id === "screen-2").objects.find((o) => o.id === "s2-button")
    const tapButton = () => phone.tap((button.x + button.width / 2) * scale, top + (button.y + button.height / 2) * scale)
    // The hold: one finger still for 6 s, on no control.
    const hold = () => phone.swipe(20 * scale, 20 * scale, 20 * scale, 20 * scale, 6000)

    // 1. The button and a PIN.
    let status = await deploy(client, MQTT_URL, found.instanceId, await bundle(fixture, project, { type: "open-device-settings" }, PIN))
    if (status.state !== "applied") throw new Error(`the first deploy: ${JSON.stringify(status)}`)
    // Settings left open (settings-main.js ends on the main page) stay open
    // over a project that arrives (the spec's edge cases): closed first.
    await until("the project behind the settings", (x) => !x.page || !!item(x, "Close"), 20_000)
    if ((await settings()).page === "main") await tapItem("Close")
    await until("the project shown", (x) => !x.page, 20_000)
    await sleep(1500)
    await hold()
    await sleep(800)
    result(!(await settings()).page, "a project with the button: the hold does not open the settings")

    await tapButton()
    let s = await until("the PIN pad", (x) => x.page === "pin" && item(x, "line"))
    result(item(s, "line").detail === "Enter the PIN", "the button asks for the PIN first")
    for (let i = 1; i <= 3; i++) await typePin("0000")
    s = await until("the lock", (x) => /^Locked - try again in \d+ s$/.test(item(x, "line")?.detail || ""))
    result(item(s, "line").tone === "alarm", `three wrong PINs lock it: «${item(s, "line").detail}»`)
    await tapItem("Cancel")
    await until("back on the project", (x) => !x.page)
    await tapButton()
    s = await until("the PIN pad again", (x) => x.page === "pin" && item(x, "line"))
    result(/^Locked/.test(item(s, "line").detail), "closed and opened again: still locked")
    await typePin(PIN)
    s = await settings()
    result(s.page === "pin", "the right PIN while locked is not taken")
    console.log("  (the minute's lock running out)")
    await until("the lock over", (x) => item(x, "line")?.detail === "Enter the PIN" || item(x, "line")?.detail === "Wrong PIN", 65_000)
    await typePin(PIN)
    s = await until("the main page", (x) => x.page === "main" && item(x, "Close"))
    result(true, "the right PIN opens the main page, with «Close»")
    await tapItem("Close")
    await until("back on the project", (x) => !x.page)

    // 2. The old id, and no PIN: deployed over one with a PIN, it takes it away.
    status = await deploy(client, MQTT_URL, found.instanceId, await bundle(fixture, project, { type: "goto-setup-mode" }, null))
    if (status.state !== "applied") throw new Error(`the second deploy: ${JSON.stringify(status)}`)
    await sleep(2000)
    await tapButton()
    s = await until("the settings", (x) => !!x.page)
    result(s.page === "main", `the old id «goto-setup-mode» opens them, and with no PIN in the project none is asked (${s.page})`)
    await tapItem("Close")
    await until("back on the project", (x) => !x.page)

    // 3. No button: the hold opens them.
    status = await deploy(client, MQTT_URL, found.instanceId, await bundle(fixture, project, { type: "send-mqtt", mqttTopic: "hil/cmd", mqttMessage: "go" }, null))
    if (status.state !== "applied") throw new Error(`the third deploy: ${JSON.stringify(status)}`)
    await sleep(2000)
    await hold()
    s = await until("the settings after the hold", (x) => !!x.page, 5000)
    result(s.page === "main", "a project with no button: the hold opens the settings")
    await tapItem("Close")
  } catch (err) {
    failed++
    console.log(`  FAIL ${err.message}`)
  } finally {
    client.end(true)
  }
  console.log(failed ? `FAIL - ${failed} check(s) failed` : "PASS - the settings opened from a project in the app, through the PIN")
  process.exit(failed ? 1 : 0)
}

main().catch((err) => {
  console.log(`FAIL - ${err.message}`)
  process.exit(1)
})
