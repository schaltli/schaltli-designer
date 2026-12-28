// Driving a board's device settings over USB (designer
// docs/2026-11-18-device-settings.md): what the open page says (`hil-ui`,
// deviceui::describe), taps on its items by their labels, typing on the
// screen's keyboard. Shared by the settings' HIL scripts
// (hil/waveshare4v3b/settings-*.js); everything works with no network.
//
// With `--ring tap` or `--ring key` on a script's command line (the knob and
// the T-Encoder Pro, tasks/device-settings-todo.md K2) every tap on an item
// and every key typed goes by the ring instead: `hil-turn` moves the focus
// onto it, then a tap beside every item (the knob, which has no key) or
// `hil-press` (the T-Encoder Pro's key) confirms it.

const { send, tap } = require("./usb-touch")

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function ringFromArgs(argv = process.argv) {
  const i = argv.indexOf("--ring")
  if (i < 0) return null
  const how = argv[i + 1]
  if (how !== "tap" && how !== "key") throw new Error("--ring tap|key: what confirms the focus")
  return how
}

// `afterTap(x, y)`, if given, is awaited after every tap the helpers send -
// first-setup.js --frames takes a picture there for the film.
//
// `keepAwakeMs`, if given: when the last tap is longer ago than that, the
// page's title is tapped first - it does nothing but keep «Idle after» (15 s
// from the factory) from darkening the display and closing the page, which
// pictures taken between taps can otherwise outlast (2026-12-07). That tap
// gets no afterTap.
function forPort(port, { ring = ringFromArgs(), afterTap = null, keepAwakeMs = 0 } = {}) {
  let lastTapAt = Date.now()
  const tapAt = async (x, y) => {
    if (keepAwakeMs && Date.now() - lastTapAt > keepAwakeMs) {
      const title = ui()?.items.find((i) => i.kind === "title")
      if (title) {
        tap(port, ...middle(title))
        await sleep(500)
      }
    }
    tap(port, x, y)
    lastTapAt = Date.now()
    if (afterTap) await afterTap(x, y)
  }
  if (ring) console.log(`  by the ring: hil-turn to an item, ${ring === "key" ? "hil-press" : "a tap beside every item"} to confirm it`)
  // The open settings page, or { page: "none" } when none is open, or null
  // when the board's answer could not be read.
  // A line that does not parse - a byte lost on the USB now and then - is
  // asked for again, up to three times.
  function ui() {
    for (let attempt = 0; attempt < 3; attempt++) {
      const line = send(port, "hil-ui", 4000)
      if (line === "[hil] ui none") return { page: "none", items: [] }
      try {
        return JSON.parse(line.slice("[hil] ui ".length))
      } catch {}
    }
    return null
  }

  // Polls until `test(page)` holds or the time is up; the last page either way.
  async function until(test, ms, every = 1500) {
    const deadline = Date.now() + ms
    let page = null
    while (Date.now() < deadline) {
      page = ui()
      if (page && test(page)) return page
      await sleep(every)
    }
    return page
  }

  async function tapItem(page, label, wait = 900) {
    const it = item(page, label)
    if (!it) throw new Error(`no «${label}» on the ${page?.page} page`)
    await act(page, it)
    await sleep(wait)
  }

  // A tap on the item - or, by the ring, the focus moved onto it and
  // confirmed. An item that does nothing (a title tapped to wake the
  // display) is tapped either way.
  async function act(page, it) {
    if (!ring || it.action === "none") {
      await tapAt(...middle(it))
      return
    }
    await ringTo(page, it)
    if (ring === "key") {
      const answer = send(port, "hil-press")
      if (!/\[hil\] press/.test(answer)) throw new Error(`hil-press not taken: ${answer.trim().slice(0, 80)}`)
    } else {
      await tapAt(...beside(page))
    }
  }

  // The focus onto `it` the short way round: the items that act, in the
  // page's order, as deviceui::moveFocus steps over them.
  async function ringTo(page, it) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const acting = page.items.filter((i) => i.action !== "none")
      const same = (i) => i.label === it.label && i.kind === it.kind && i.index === it.index
      const target = acting.findIndex(same)
      if (target < 0) throw new Error(`«${it.label}» is not on the ${page.page} page any more`)
      const at = acting.findIndex((i) => i.focused)
      if (at === target) return
      const n = acting.length
      let delta
      if (at < 0) {
        delta = target + 1 <= n - target ? target + 1 : -(n - target)
      } else {
        delta = target - at
        if (delta > n / 2) delta -= n
        if (delta < -n / 2) delta += n
      }
      const answer = send(port, `hil-turn ${delta}`)
      if (!/\[hil\] turn/.test(answer)) throw new Error(`hil-turn not taken: ${answer.trim().slice(0, 80)}`)
      await sleep(350)
      page = ui() ?? page
    }
    throw new Error(`the ring did not reach «${it.label}»`)
  }

  // A tap on the page's title: wakes a dark display, does nothing else.
  async function wake() {
    const page = ui()
    const title = page?.items.find((i) => i.kind === "title")
    if (title) {
      await tapAt(...middle(title))
      await sleep(700)
    }
  }

  // Types on the screen's keyboard, finding each key by its label and
  // reaching it through Shift or the other layer as a finger would.
  async function type(text) {
    for (const ch of text) {
      let typed = false
      for (let attempt = 0; attempt < 4 && !typed; attempt++) {
        const page = ui()
        const key = page?.items.find((i) => i.kind === "key" && i.label === ch)
        if (key) {
          await act(page, key)
          await sleep(350)
          typed = true
          break
        }
        const keys = page?.items.filter((i) => i.kind === "key").map((i) => i.label) ?? []
        const upper = /[A-Z]/.test(ch)
        const lowerShown = keys.includes("a") || keys.includes("q")
        const symbol = /[0-9!-/:-@[-`{-~]/.test(ch)
        const next = upper && lowerShown ? "Shift" : keys.includes("ABC") && !symbol ? "ABC" : keys.includes("123") ? "123" : "ABC"
        await tapItem(page, next, 450)
      }
      if (!typed) throw new Error(`no key for «${ch}» on any layer`)
    }
  }

  // Empties the keyboard's line: «Del» once for every character in it.
  async function clearLine() {
    const page = ui()
    const line = page?.items.find((i) => i.kind === "text")
    const n = [...(line?.label ?? "")].length
    for (let i = 0; i < n; i++) {
      const p = i === 0 ? page : ui()
      await tapItem(p, "Del", 300)
    }
  }

  // From the main page: WiFi, the scan, the network, its password, OK.
  // `check(ok, what)` hears what each step showed.
  async function joinWifi(ssid, password, check = () => {}) {
    let page = await until((p) => p.page === "main", 10000)
    await tapItem(page, "Schaltli is running") // wakes a dark display; does nothing else
    await tapItem(page, "WiFi")
    page = await until((p) => p.page === "wifi" && p.items.some((i) => i.kind === "network"), 30000)
    // A scan can miss a network a weak board hears only now and then (the
    // knob at -74 dBm, 2026-11-28 - and was then left with no WiFi): «Scan»
    // again, three times, before giving up.
    for (let again = 0; again < 3 && !page?.items.some((i) => i.kind === "network" && i.label === ssid); again++) {
      console.log(`  «${ssid}» not in the list yet: «Scan» again`)
      await tapItem(page, "Scan", 1500)
      page = await until((p) => p.page === "wifi" && p.items.some((i) => i.kind === "network" && i.label === ssid), 20000)
    }
    const row = page?.items.find((i) => i.kind === "network" && i.label === ssid)
    if (!row) throw new Error(`«${ssid}» is not in the list: ${page?.items.filter((i) => i.kind === "network").map((i) => i.label).join(", ")}`)
    await tapItem(page, ssid, 0)
    await sleep(1000)
    page = ui()
    if (page?.page !== "wifi-password") throw new Error(`picking «${ssid}» did not open its password: ${page?.page}`)
    check(!!item(page, `Password for ${ssid}`), `its password asked on the keyboard: «Password for ${ssid}»`)
    await type(password)
    page = ui()
    check(!!item(page, password), "the line shows what was typed")
    await tapItem(page, "OK", 1500)
  }

  return { ui, until, tapItem, wake, type, clearLine, joinWifi, ring }
}

// A spot beside every item that acts, on the top edge above the page's
// middle: inside the knob's circle and in the 4.3B's colour frame alike.
function beside(page) {
  const xs = page.items.flatMap((i) => [i.x, i.x + i.w])
  const x = Math.round((Math.min(...xs) + Math.max(...xs)) / 2)
  for (const y of [4, 8, 12]) {
    if (!page.items.some((i) => i.action !== "none" && x >= i.x && x < i.x + i.w && y >= i.y && y < i.y + i.h)) return [x, y]
  }
  throw new Error(`no spot beside the items on the ${page.page} page`)
}

const item = (page, label) => page?.items.find((i) => i.label === label)
const middle = (i) => [i.x + Math.floor(i.w / 2), i.y + Math.floor(i.h / 2)]

// What the scripts need of the board under test, from its own DDF: its
// device id (a project installs only with it) and its panel. `empty` is a
// spot outside the 360×360 smoke-test project the scripts install, where a
// hold is a hold and nothing else - the 4.3B's 800×480 and the 4"'s 480×480
// alike (tasks/device-settings-todo.md F10). `round`: the Knob and the
// LiliGo, whose settings sit in the square inside the circle and have no
// colour frame (K1).
async function boardOf(device) {
  const { loadDdf } = require("./conformance/ddf")
  const ddf = await loadDdf(device)
  const { width, height } = ddf.screen
  // `paper`: an e-paper panel (the PaperS3, P1), told by its DDF's few
  // greys - black on white, no colour frame either.
  const paper = /^(1|2|4)bit$/.test(ddf.screen.colorDepth ?? "")
  // The setup hold: where and how long. The PaperS3's is ten seconds in the
  // top left quarter (P3) - there beside the 360×360 project, not in the
  // corner below on the right where the others' lie.
  const holdAt = paper ? [Math.round(width * 0.44), Math.round(height * 0.2)] : [width - 40, height - 40]
  const holdMs = paper ? 11000 : 6000
  // `dims`: a light between on and off (DDF feature `dimming`), which offers «Idle brightness».
  const dims = (ddf.supportedFeatures ?? []).includes("dimming")
  return { deviceId: ddf.deviceId, width, height, round: ddf.screen.shape === "round", paper, dims, empty: holdAt, holdMs }
}

// The smoke test's six screens (hil/waveshare/fixtures/smoke-test.zip) as the
// board's project, `mutate(project)` applied first; resolves once the board
// is back with it after the restart an install ends with.
async function installSmokeProject(base, deviceId, mutate = null) {
  const fs = require("fs")
  const path = require("path")
  const JSZip = require("jszip")
  const zip = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, "waveshare", "fixtures", "smoke-test.zip")))
  const project = JSON.parse(await zip.file("project.json").async("string"))
  project.deviceId = deviceId
  if (mutate) mutate(project)
  zip.file("project.json", JSON.stringify(project))
  const form = new FormData()
  form.append("file", new Blob([await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" })]), "smoke.zip")
  const res = await fetch(`${base}/api/project`, { method: "POST", body: form, signal: AbortSignal.timeout(120000) })
  if (!res.ok) throw new Error(`the project was refused: ${res.status} ${(await res.text()).slice(0, 120)}`)
  await sleep(8000)
  const deadline = Date.now() + 120000
  for (;;) {
    try {
      const s = await (await fetch(`${base}/api/device-settings`, { signal: AbortSignal.timeout(5000) })).json()
      if (s.screens?.some((x) => x.id === "screen-6")) break
    } catch {}
    if (Date.now() > deadline) throw new Error("the board did not come back with the project")
    await sleep(3000)
  }
  await sleep(3000)
  return project
}

// This bench's network, for the scripts that take a board off it and bring it
// back: SCHALTLI_HOME_WIFI_SSID / _PASSWORD from the environment or
// .env.local, as hil/boards-network.js reads them.
function homeWifi() {
  const fs = require("fs")
  const file = require("path").join(__dirname, "..", ".env.local")
  const env = {}
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim())
      if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2")
    }
  }
  const of = (name) => process.env[name] ?? env[name]
  return { ssid: of("SCHALTLI_HOME_WIFI_SSID") ?? "datentrampolin", password: of("SCHALTLI_HOME_WIFI_PASSWORD") }
}

module.exports = { forPort, item, middle, sleep, boardOf, homeWifi, installSmokeProject }
