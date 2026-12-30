// Bundles the whole local test suite into one command: the Playwright
// `e2e/` suite, `hil/android/orchestrator.js` and (since 2026-08-20)
// `hil/waveshare/`'s orchestrator
// plus its smoke-test verifier - built
// 2026-07-31 (grill-me session) after repeatedly hitting the friction of
// running each of these by hand, separately, only when someone remembered
// to.
//
// Since 2026-08-29 it also runs the Android app's own JVM unit test, which
// needs no hardware: it checks that repo's copy of the arc rasterizer
// against a golden file generated from THIS repo, so a change here is what
// breaks it and the person making that change is who should see it.
//
// Since 2026-09-22 it also runs the host checks that live in the firmware
// repo (schaltli-firmware/tools/{arc-raster,level-shape,switch-shape,...}):
// the boards' own C++
// compiled for this machine and compared against the designer's recordings.
// Like the Android unit test they need no hardware, and like it they belong
// here because the recording they are held to is generated from THIS repo.
//
// Since 2026-09-18 it also lists hil/factory-flash/, which writes a factory
// image onto a blank chip over USB. That one erases the board it touches, so it
// is skipped unless armed by hand with SCHALTLI_FACTORY_FLASH=1 plus a port -
// see docs/2026-09-18-factory-image.md.
//
// Hardware-dependent HIL suites are skipped - loudly, in both the console
// output and the final summary, never silently - when their device isn't
// reachable, rather than failing the whole run just because a phone wasn't
// plugged in. (The XIAO e-paper and its suite hil/epaper/ went on
// 2026-10-12.) Some orchestrators don't fail their own exit code on a
// comparison mismatch (only on a crash), so this wrapper reads each
// one's results.json itself to decide pass/fail - see the two functions
// below. The Waveshare one does set its exit code, and also runs a check that
// never reaches results.json, so both signals are combined there.
//
// Requires the designer dev server running (`npm run dev`,
// http://localhost:3000) for every suite here, same as any orchestrator run
// alone - not started automatically (e2e's own playwright.config.ts already
// reuses/starts one for itself; the HIL scripts have no such fallback and
// will just fail with a connection error if it's down, same as running them
// directly would). Every orchestrator also needs a reachable MQTT broker
// (`npm run hil:broker` - see hil/README.md), same reasoning: not started
// automatically here either. The one exception is the Waveshare smoke-test
// verifier, which talks only to the device over HTTP and needs neither.
//
// Run: npm run test:all
// Each board's address has a default that DHCP can invalidate at any time -
// override with HIL_WAVESHARE_DEVICE / HIL_WAVESHARE_4V3B_DEVICE
// =<ip> when one has moved (a wrong address just skips that suite, loudly).

const { spawn } = require("child_process")
const { AsyncLocalStorage } = require("async_hooks")
const fs = require("fs")
const path = require("path")
const http = require("http")

const REPO_ROOT = path.join(__dirname, "..")
const { startServer: startProductionServer, PORT: PRODUCTION_PORT } = require("./e2e-prod")
const ANDROID_PROJECT = path.join(__dirname, "android/fixtures/comprehensive-test.zip")
const WAVESHARE_DEVICE = process.env.HIL_WAVESHARE_DEVICE || "192.168.1.114"
const WAVESHARE_PROJECT = path.join(__dirname, "waveshare/fixtures/smoke-test.zip")
// The 4.3B is a second, separate device on the network - not another mode
// of the knob - so it has its own address.
const WAVESHARE_4V3B_DEVICE = process.env.HIL_WAVESHARE_4V3B_DEVICE || "192.168.1.117"
// Its USB port, for internal-heap.js to clear the large project it installs
// when the board comes back from it without a network (2026-11-01).
const WAVESHARE_4V3B_PORT = process.env.HIL_WAVESHARE_4V3B_PORT || "COM3"
// The Waveshare 4" (tasks/waveshare-4-plan.md, 2026-10-31): the 4.3B's
// firmware on a 480 x 480 square, so the 4.3B's suites, in a lane of its
// own ("ws4").
const WAVESHARE_4_DEVICE = process.env.HIL_WAVESHARE_4_DEVICE || "192.168.1.122"
const WAVESHARE_4_PORT = process.env.HIL_WAVESHARE_4_PORT || "COM10"
// The RGB boards, for the suites written for the 4.3B that run on both: the
// lane, the address, the name in a heading, and what the pixel-clock check
// compares the default with (the 4"'s link drops altogether at 16 MHz).
const RGB_BOARDS = [
  ["4v3b", WAVESHARE_4V3B_DEVICE, "4.3B", []],
  ["ws4", WAVESHARE_4_DEVICE, '4"', ["--compare", "12000000"]],
]
const PAPERS3_DEVICE = process.env.HIL_PAPERS3_DEVICE || "192.168.1.118"
// The LilyGO T-Encoder Pro (tasks/lilygo-t-encoder-pro-plan.md, 2026-11-22):
// the knob's firmware on a 390 px AMOLED, in a lane of its own ("tenc"). It
// runs the suites that build their project from the board's own DDF; the
// knob's smoke fixture and layout screens are the knob's. Its inputs are
// checked by hand (hil/tencoder/input-check.js), nobody turns a ring here.
const TENCODER_DEVICE = process.env.HIL_TENCODER_DEVICE || "192.168.1.58"
// The round boards' USB ports, for the device settings' scripts, which tap
// and read the page over USB (tasks/device-settings-todo.md K1).
const WAVESHARE_PORT = process.env.HIL_WAVESHARE_PORT || "COM4"
const TENCODER_PORT = process.env.HIL_TENCODER_PORT || "COM9"
const PAPERS3_PORT = process.env.HIL_PAPERS3_PORT || "COM5"
// The boards on the round firmware (schaltli-firmware src/main.cpp), which
// leaves out the checks that firmware does not report on.
const ROUND_FIRMWARE = new Set(["knob", "tenc"])
// The Android app repo, checked out alongside this one. Its arc-rasterizer
// unit test is the only step here that needs no device at all - see the
// android-unit block below for why it runs from this suite anyway.
const ANDROID_REPO = process.env.SCHALTLI_ANDROID_REPO || path.join(REPO_ROOT, "..", "schaltli-android")
// The Waveshare firmware repo, checked out alongside this one. It owns the
// editable DDF source for both of its boards; the 4.3B's built zip is
// checked in here so the freshness check below can compare against it
// without a device present. (It no longer lacks an HTTP server - it serves
// its own /ddf.zip and announces it over MQTT like the knob does.)
const FIRMWARE_REPO = process.env.SCHALTLI_FIRMWARE_REPO || path.join(REPO_ROOT, "..", "schaltli-firmware")
const ADB = process.env.ANDROID_ADB_PATH ||
  path.join(process.env.LOCALAPPDATA || "", "Android", "Sdk", "platform-tools", "adb.exe")

// Gradle, in decreasing order of "this is what the developer actually
// uses": the repo's own wrapper, then a wrapper distribution Android
// Studio has already unpacked, then whatever is on PATH. The Android
// project is built from Studio and carries no wrapper script of its own,
// so without the second option this step would skip on the very machine it
// was written on.
function findGradle() {
  const wrapper = path.join(ANDROID_REPO, process.platform === "win32" ? "gradlew.bat" : "gradlew")
  if (fs.existsSync(wrapper)) return wrapper

  const distsDir = path.join(process.env.USERPROFILE || process.env.HOME || "", ".gradle", "wrapper", "dists")
  if (fs.existsSync(distsDir)) {
    const binary = process.platform === "win32" ? "gradle.bat" : "gradle"
    for (const dist of fs.readdirSync(distsDir).sort().reverse()) {
      const distPath = path.join(distsDir, dist)
      if (!fs.statSync(distPath).isDirectory()) continue
      for (const hash of fs.readdirSync(distPath)) {
        const candidate = path.join(distPath, hash, dist.replace(/-(bin|all)$/, ""), "bin", binary)
        if (fs.existsSync(candidate)) return candidate
      }
    }
  }

  return process.platform === "win32" ? null : "gradle"
}

// Gradle needs a JVM, and finding one is a separate problem from finding
// Gradle - which cost a whole run to learn. This machine has a Gradle
// unpacked under ~/.gradle and no java on PATH at all, so findGradle()
// succeeded, the wrapper started, and the step reported "exit code 9009" -
// Windows for "command not found". Nothing was broken; the gate was simply
// red because a JVM was invisible.
//
// Same order of preference as findGradle: whatever the developer actually
// uses first. Android Studio bundles a JBR and does not put it on PATH,
// which is exactly why this has to be looked for rather than assumed.
function findJavaHome() {
  if (process.env.JAVA_HOME && fs.existsSync(path.join(process.env.JAVA_HOME, "bin"))) {
    return process.env.JAVA_HOME
  }
  const exe = process.platform === "win32" ? "java.exe" : "java"
  const candidates = [
    path.join("C:", "Program Files", "Android", "Android Studio", "jbr"),
    path.join("C:", "Program Files", "Android", "Android Studio", "jre"),
    path.join(process.env.LOCALAPPDATA || "", "Programs", "Android Studio", "jbr"),
    path.join(process.env.HOME || "", "Applications", "Android Studio.app", "Contents", "jbr", "Contents", "Home"),
    "/usr/lib/jvm/default-java",
  ]
  for (const home of candidates) {
    if (home && fs.existsSync(path.join(home, "bin", exe))) return home
  }
  return null
}

function httpGetStatus(url, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      res.resume()
      resolve(res.statusCode)
    })
    req.on("timeout", () => {
      req.destroy()
      resolve(null)
    })
    req.on("error", () => resolve(null))
  })
}

// Lanes (2026-10-13): every block below is a step of one lane - the host,
// or one device - and the lanes run at the same time, each its steps one
// after another. The four devices have nothing to do with each other, and
// one after another the run took 50 min, 17 of them the 4.3B's alone.
// A step's output goes to its lane's log (hil/test-all-logs/<lane>.log) and
// to the console, each line marked with its lane.
//
// --quick runs only the steps marked quick: the e2e suite and each device's
// core checks, in about ten minutes (npm run test:quick). The full run is
// for before a release.
const QUICK = process.argv.includes("--quick")

// Every step's requests to a device carry the test interface's password
// (hil/device-auth.js, contract §6): loaded into this process and, through
// NODE_OPTIONS, into every node a step starts.
require("./device-auth")
process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ? process.env.NODE_OPTIONS + " " : ""}--require ${path.join(__dirname, "device-auth.js")}`
const LOG_DIR = path.join(__dirname, "test-all-logs")
const laneContext = new AsyncLocalStorage()
const plainLog = console.log.bind(console)
const plainWarn = console.warn.bind(console)

function laneWrite(lane, text) {
  fs.appendFileSync(lane.logFile, text)
  lane.pending += text
  const lines = lane.pending.split(/\r?\n/)
  lane.pending = lines.pop()
  for (const line of lines) plainLog(`[${lane.name}] ${line}`)
}
for (const [name, plain] of [["log", plainLog], ["warn", plainWarn]]) {
  console[name] = (...args) => {
    const lane = laneContext.getStore()
    if (!lane) return plain(...args)
    laneWrite(lane, args.map(String).join(" ") + "\n")
  }
}

function run(cmd, args, opts = {}) {
  const lane = laneContext.getStore()
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: lane ? ["ignore", "pipe", "pipe"] : "inherit", shell: true, ...opts })
    if (lane) {
      child.stdout.on("data", (d) => laneWrite(lane, d.toString()))
      child.stderr.on("data", (d) => laneWrite(lane, d.toString()))
    }
    child.on("close", (code) => resolve(code))
    child.on("error", () => resolve(1))
  })
}

// What lanes must not do at the same time: a firmware update through the
// designer's Deploy dialog. Three at once - three dialogs, three images
// through the dev server - and one dialog lost its broker connection, which
// it does not make again, and never saw "Rebooting" though the board
// updated (2026-10-13; alone it passes).
const locks = new Map()
async function exclusively(name, fn) {
  const before = locks.get(name) || Promise.resolve()
  let release
  const mine = new Promise((r) => (release = r))
  locks.set(name, before.then(() => mine))
  await before
  try {
    return await fn()
  } finally {
    release()
  }
}

// Not `adb -s <serial> get-state`, because we don't have a serial yet - this
// IS how we find one. Filters out "unauthorized"/"offline" lines, which
// `adb devices` lists but which can't actually run anything.
async function adbConnectedDevice() {
  if (!fs.existsSync(ADB)) return null
  return new Promise((resolve) => {
    const child = spawn(ADB, ["devices"])
    let out = ""
    child.stdout.on("data", (d) => (out += d))
    child.on("close", () => {
      const line = out
        .split("\n")
        .slice(1)
        .map((l) => l.trim())
        .find((l) => /\tdevice$/.test(l))
      resolve(line ? line.split("\t")[0] : null)
    })
    child.on("error", () => resolve(null))
  })
}

// Removed before each suite runs, so what readResults() finds afterwards is
// that run's or nothing. A run that died before writing its report - no
// broker, no phone announcing itself - used to leave the previous run's file
// in place, and the summary called it PASS 12/12 (issue #13, 2026-09-23).
function clearResults(reportDir) {
  fs.rmSync(path.join(reportDir, "results.json"), { force: true })
}

function readResults(reportDir) {
  const p = path.join(reportDir, "results.json")
  if (!fs.existsSync(p)) return null
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"))
  } catch {
    return null
  }
}

// The 4.3B's «Pixel clock» as someone set it (#94), or null where it cannot
// be read; setPixelClock saves one, 0 being the board's own.
async function pixelClockOf(device) {
  try {
    const res = await fetch(`http://${device}/api/device-settings`, { signal: AbortSignal.timeout(8000) })
    return (await res.json()).pixelClockMHz ?? null
  } catch {
    return null
  }
}
async function setPixelClock(device, mhz) {
  try {
    const res = await fetch(`http://${device}/api/device-settings`, {
      method: "POST",
      body: new URLSearchParams({ pixelClockMHz: String(mhz) }),
      signal: AbortSignal.timeout(8000),
    })
    return (await res.json()).success === true
  } catch {
    return false
  }
}

async function main() {
  const summary = []
  // How long each block took: the time since the entry before it in the same
  // lane, so the summary says where a slow run spends its minutes.
  const startedAt = Date.now()
  let lastEntryAt = startedAt
  const pushEntry = summary.push.bind(summary)
  summary.push = (...entries) => {
    const now = Date.now()
    const lane = laneContext.getStore()
    const since = lane ? lane.lastEntryAt : lastEntryAt
    for (const entry of entries) {
      entry.seconds = Math.round((now - since) / 1000)
      entry.lane = lane ? lane.name : entry.lane || ""
    }
    if (lane) lane.lastEntryAt = now
    else lastEntryAt = now
    return pushEntry(...entries)
  }

  // The steps by lane, in the order declared; they run once all are.
  const lanes = new Map()
  const finale = []
  // HIL_LANES=knob,tenc runs those lanes alone, without the after-lanes
  // finale (timing, the board pairs): a lane a run lost - a board off its network - again, without
  // the rest.
  const ONLY = process.env.HIL_LANES ? process.env.HIL_LANES.split(",").map((l) => l.trim()) : null
  const step = (lane, fn, { quick = false } = {}) => {
    if (QUICK && !quick) return
    if (ONLY && !ONLY.includes(lane)) return
    if (!lanes.has(lane)) lanes.set(lane, [])
    lanes.get(lane).push(fn)
  }
  // After every lane: what wants the machine to itself (timing) or two
  // boards at once (the local-topics pair).
  const afterLanes = (fn, { quick = false } = {}) => {
    if (QUICK && !quick) return
    if (process.env.HIL_LANES) return
    finale.push(fn)
  }

  // First, and deliberately cheap: it needs no device, no broker and not
  // even the dev server, so it is the one step that can fail before
  // anything else is set up. It runs here rather than only inside
  // `next build` because nothing in this workflow builds - the dev server
  // compiles on demand and never type-checks the whole tree. Zero errors
  // since 2026-08-22; before that the gate was off in next.config.mjs and
  // 28 had accumulated behind it.
  step("host", async () => {
    console.log("\n=== typecheck (tsc) ===")
    const typeCode = await run("npm", ["run", "typecheck"], { cwd: REPO_ROOT })
    summary.push({
      name: "typecheck",
      status: typeCode === 0 ? "PASS" : "FAIL",
      detail: typeCode === 0 ? "" : `exit code ${typeCode}`,
      report: "",
    })
  }, { quick: true })

  step("host", async () => {
    console.log("\n=== e2e (Playwright) ===")
    // Against the production server started below, before the lanes.
    const e2eCode = await run("node", ["hil/e2e-prod.js", "--grep-invert", '"@alone|@dev"'], {
      cwd: REPO_ROOT,
      env: { ...process.env, E2E_PROD_EXTERNAL: "1" },
    })
    summary.push({
      name: "e2e",
      status: e2eCode === 0 ? "PASS" : "FAIL",
      detail: e2eCode === 0 ? "" : `exit code ${e2eCode}`,
      report: "playwright-report/index.html",
    })
  }, { quick: true })

  // Specs tagged @alone measure time (e2e/preview-performance.spec.ts, #58):
  // beside three other browsers and the dev server they measure the machine,
  // not the code - 0.6 s alone, 1.2 s in the full run (2026-10-09). So they
  // run after the rest, one browser at a time.
  // After the lanes: beside them it would measure the machine.
  // Against the production build, which is what a user runs: React 19's
  // development build, since Next.js 16 (3c5f47c), doubled the click in a
  // large project at 10x CPU - 0.6-0.9 s before, 1.3-1.9 s after on `next
  // dev`, 0.6-0.7 s built (2026-10-27).
  afterLanes(async () => {
    console.log("\n=== e2e timing (Playwright, @alone, one worker, production build) ===")
    const timedCode = await run("node", ["hil/e2e-prod.js", "--grep", "@alone"], {
      cwd: REPO_ROOT,
      env: { ...process.env, E2E_PROD_EXTERNAL: "1", PW_WORKERS: "1" },
    })
    // And @dev: what only `next dev` can do (a file added to public/ served
    // at once), skipped against the production build.
    console.log("\n=== e2e @dev (Playwright, next dev) ===")
    const devCode = await run("npx", ["playwright", "test", "--grep", "@dev", "--workers=1"], { cwd: REPO_ROOT })
    const aloneCode = timedCode || devCode
    summary.push({
      name: "e2e timing",
      status: aloneCode === 0 ? "PASS" : "FAIL",
      detail: aloneCode === 0 ? "" : `exit code ${aloneCode}`,
      report: "playwright-report/index.html",
    })
  })

  // The firmware's own rasterisers and shape rules, compiled for this machine
  // and held to the very recordings the Android port is held to - before
  // anything is flashed.
  //
  // Built 2026-09-22, while the arc, the pill and the switch were ported to
  // four targets in a day. Each one compiles the real source file out of the
  // firmware repo behind a few Arduino shims, so what it checks is the code
  // the board runs and not a copy of it. That is why they belong here rather
  // than after the boards: they answer "do the ports agree with the designer"
  // in seconds, on any machine, without a device - and a disagreement found
  // here saves flashing three boards to find it on glass.
  //
  // They need no device, no broker and no dev server, only a desktop C++
  // compiler. Without one each leaves with exit code 2 and is reported
  // SKIPPED, loudly, the same as a board nobody plugged in - never passed.
  const hostChecks = [
    { name: "fw-arc-raster", repo: FIRMWARE_REPO, script: "tools/arc-raster/run.js", detail: "arc rasterizer agrees with the designer" },
    { name: "fw-level-shape", repo: FIRMWARE_REPO, script: "tools/level-shape/run.js", detail: "bar and slider shapes agree with the designer" },
    { name: "fw-switch-shape", repo: FIRMWARE_REPO, script: "tools/switch-shape/run.js", detail: "switch shapes and colours agree with the designer" },
    { name: "fw-pill-raster", repo: FIRMWARE_REPO, script: "tools/pill-raster/run.js", detail: "the quick pill coverage and the row spans agree with the full sampling" },
    { name: "fw-theme-variant", repo: FIRMWARE_REPO, script: "tools/theme-variant/run.js", detail: "the light/dark swap follows the designer's reader rule" },
    // Not a port of the designer but the font tool both sides' glyphs come
    // from (docs/2026-11-01-4bit-fonts.md); needs Python with Pillow, not a
    // compiler, and is SKIPPED without one the same way.
    { name: "fw-ttf-to-bdf", repo: FIRMWARE_REPO, script: "tools/ttf-to-bdf-check/run.js", detail: "1-bit fonts unchanged, 4-bit fonts reproducible and well formed" },
    // The designer's own, needs ffmpeg once to prepare its frames.
    { name: "camera-server", repo: path.join(__dirname, ".."), script: "hil/camera-server-check.js", detail: "the fake camera does what the device tests rely on", skipDetail: "no ffmpeg - see output above" },
  ]
  for (const check of hostChecks) step("host", async () => {
    console.log(`\n=== ${check.name} (host, no hardware) ===`)
    const script = path.join(check.repo, check.script)
    if (!fs.existsSync(script)) {
      console.warn(`SKIPPED - not found at ${script}`)
      summary.push({ name: check.name, status: "SKIPPED", detail: "firmware repo not checked out", report: "" })
      return
    }
    const exitCode = await run("node", [check.script], { cwd: check.repo })
    summary.push({
      name: check.name,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? check.skipDetail || "no desktop C++ compiler, or no golden file - see output above"
          : exitCode === 0
            ? check.detail
            : `exit code ${exitCode} - see output above`,
      report: "",
    })
  }, { quick: true })

  // The recorder as its own process against the bench's broker
  // (tasks/charts-recorder-plan.md R6): a want in, history out, its file
  // across a restart. Skipped without a broker or with another recorder on it.
  // Under the boards' charts lock: a recorder running here made their
  // charts steps skip (2026-10-29).
  step("host", () => exclusively("history-broker", async () => {
    const exitCode = await run("node", ["hil/recorder.js"], { cwd: path.join(__dirname, "..") })
    summary.push({
      name: "recorder",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail: exitCode === 2 ? "no broker, or another recorder on it - see output above" : exitCode === 0 ? "the recorder records and lays the history, and keeps it over a restart" : `exit code ${exitCode} - see output above`,
      report: "",
    })
  }), { quick: true })

  // The firmware's own unit tests on the PC: the shared placeholder and live
  // value vectors against its C++ ports, and the popup fence
  // (schaltli-firmware platformio.ini [env:native]). Needs PlatformIO and a
  // host GCC; skipped with a warning without them.
  step("host", async () => {
    console.log("\n=== fw-native (host, no hardware) ===")
    if (!fs.existsSync(path.join(FIRMWARE_REPO, "platformio.ini"))) {
      console.warn(`SKIPPED - firmware repo not checked out at ${FIRMWARE_REPO}`)
      summary.push({ name: "fw-native", status: "SKIPPED", detail: "firmware repo not checked out", report: "" })
    } else {
      const exitCode = await run("pio", ["test", "-e", "native"], { cwd: FIRMWARE_REPO })
      const missing = exitCode === 9009 || exitCode === 127
      summary.push({
        name: "fw-native",
        status: exitCode === 0 ? "PASS" : missing ? "SKIPPED" : "FAIL",
        detail: exitCode === 0 ? "placeholder and live value vectors, popup fence" : missing ? "pio not found - install PlatformIO Core" : `exit code ${exitCode} - see output above`,
        report: "",
      })
    }
  }, { quick: true })

  step("knob", async () => {
    console.log(`\n=== Waveshare HIL (device: ${WAVESHARE_DEVICE}) ===`)
    const waveshareReachable = (await httpGetStatus(`http://${WAVESHARE_DEVICE}/snapshot.bmp`)) === 200
    if (!waveshareReachable) {
      console.warn(`SKIPPED - device not reachable at http://${WAVESHARE_DEVICE}/snapshot.bmp (set HIL_WAVESHARE_DEVICE to override)`)
      summary.push({ name: "waveshare-HIL", status: "SKIPPED", detail: `device unreachable at ${WAVESHARE_DEVICE}`, report: "hil/waveshare/report/index.html" })
    } else if (!fs.existsSync(WAVESHARE_PROJECT)) {
      console.warn(`SKIPPED - fixture not found: ${WAVESHARE_PROJECT}`)
      summary.push({ name: "waveshare-HIL", status: "SKIPPED", detail: "fixture missing", report: "hil/waveshare/report/index.html" })
    } else {
      clearResults(path.join(__dirname, "waveshare/report"))
      const exitCode = await run("node", ["hil/waveshare/orchestrator.js", "--project", WAVESHARE_PROJECT, "--device", WAVESHARE_DEVICE], { cwd: REPO_ROOT })
      const results = readResults(path.join(__dirname, "waveshare/report"))
      if (!results) {
        summary.push({ name: "waveshare-HIL", status: "FAIL", detail: `crashed (exit code ${exitCode}) - see output above`, report: "hil/waveshare/report/index.html" })
      } else {
        const passed = results.filter((r) => r.pass).length
        const visualOk = passed === results.length && results.length > 0
        // Unlike the other two orchestrators, this one *does* set its own exit
        // code on a mismatch - and it also runs a check that never reaches
        // results.json: the knob's two directions are asserted through MQTT,
        // which has no image pair to put in the report. Reading only
        // results.json would call the whole suite green while that check
        // failed, so the exit code decides too.
        const ok = visualOk && exitCode === 0
        const detail = visualOk && exitCode !== 0
          ? `${passed}/${results.length} visual cases, but a non-visual check failed - see output above`
          : `${passed}/${results.length} visual cases`
        summary.push({ name: "waveshare-HIL", status: ok ? "PASS" : "FAIL", detail, report: "hil/waveshare/report/index.html" })
      }
    }

    // Runs after the orchestrator, not before: it fires a swipe that opens the
    // screen menu overlay, which then dismisses itself on a timer, and a
    // snapshot taken while it is still up would look like a rendering bug.
    // It re-installs the fixture itself rather than inheriting whatever state
    // the orchestrator left - a test establishes its own precondition.
    console.log(`\n=== Waveshare smoke test (device: ${WAVESHARE_DEVICE}) ===`)
    if (!waveshareReachable) {
      console.warn(`SKIPPED - device not reachable at http://${WAVESHARE_DEVICE}/snapshot.bmp`)
      summary.push({ name: "waveshare-smoke", status: "SKIPPED", detail: `device unreachable at ${WAVESHARE_DEVICE}` })
    } else if (!fs.existsSync(WAVESHARE_PROJECT)) {
      console.warn(`SKIPPED - fixture not found: ${WAVESHARE_PROJECT}`)
      summary.push({ name: "waveshare-smoke", status: "SKIPPED", detail: "fixture missing" })
    } else {
      // The smoke test asks for the recovery copy, which only a deploy over
      // the broker leaves - a board whose project was erased has none
      // (2026-12-12). As before the RGB boards' pixel parity below.
      await run("node", ["hil/deploy-check.js", "--device", WAVESHARE_DEVICE], { cwd: REPO_ROOT })
      const exitCode = await run("node", ["hil/waveshare/verify-smoke-test.js", WAVESHARE_DEVICE], { cwd: REPO_ROOT })
      summary.push({
        name: "waveshare-smoke",
        status: exitCode === 0 ? "PASS" : "FAIL",
        detail: exitCode === 0 ? "render colors, screen switch, a retired screen menu skipped" : `exit code ${exitCode} - see output above`,
      })
    }
  })

  // Layout containers (hil/layout/containers.js, docs/2026-10-02-layout.md):
  // a screen built with a stack, a grid and a row at the steps S, M and L,
  // laid out and exported by the designer, against the device pixel for
  // pixel. Fails as well when two objects of a container overlap. After the
  // knob's smoke test, which needs its own fixture installed; the knob's
  // orchestrator compares only the screens (--screens-only), its other
  // checks being about the smoke-test fixture.
  for (const board of [
    { name: "knob", device: WAVESHARE_DEVICE, orchestrator: "hil/waveshare/orchestrator.js", report: "waveshare/report", extra: ["--screens-only"] },
    { name: "4v3b", device: WAVESHARE_4V3B_DEVICE, orchestrator: "hil/waveshare4v3b/orchestrator.js", report: "waveshare4v3b/report", extra: [] },
    { name: "ws4", device: WAVESHARE_4_DEVICE, orchestrator: "hil/waveshare4v3b/orchestrator.js", report: "waveshare4/report", extra: ["--report", path.join(__dirname, "waveshare4/report")] },
  ]) step(board.name, async () => {
    console.log(`
=== ${board.name} layout containers (device: ${board.device}) ===`)
    const reachable = (await httpGetStatus(`http://${board.device}/snapshot.bmp`)) === 200
    if (!reachable) {
      console.warn(`SKIPPED - device not reachable at http://${board.device}/snapshot.bmp`)
      summary.push({ name: `${board.name}-layout`, status: "SKIPPED", detail: `device unreachable at ${board.device}` })
      return
    }
    const built = await run("node", ["hil/layout/containers.js", board.name, "--upload", "--device", board.device], { cwd: REPO_ROOT })
    let detail = `overlaps, or could not build or install the screens (exit code ${built})`
    let ok = false
    if (built === 0) {
      clearResults(path.join(__dirname, board.report))
      const zip = path.join(__dirname, "layout", "out", `containers-${board.name}.zip`)
      await run("node", [board.orchestrator, "--device", board.device, "--project", zip, ...board.extra], { cwd: REPO_ROOT })
      const results = readResults(path.join(__dirname, board.report))
      if (results) {
        const passed = results.filter((r) => r.pass).length
        ok = passed === results.length && results.length > 0
        detail = `${passed}/${results.length} screens, worst ${results.reduce((m, r) => Math.max(m, r.diffPixels || 0), 0)}px`
      } else {
        detail = "the comparison crashed - see output above"
      }
    }
    summary.push({ name: `${board.name}-layout`, status: ok ? "PASS" : "FAIL", detail, report: `hil/${board.report}/index.html` })
  })

  // The device settings on the round boards (tasks/device-settings-todo.md
  // K1): the status screen with no project (erased over USB), the test
  // pattern with one finger, and a WiFi missing at boot - the settings, no
  // access point, the project back when it comes. Before the MQTT deploy
  // check below: the erase takes the recovery copy with the project, and that
  // deploy leaves a new one for the next run's verify-smoke-test.js.
  //
  // K2: the 4.3B's WiFi, MQTT and Display pages on them too, every tap and
  // every key typed by the ring (hil/device-settings-ui.js) - confirmed by a
  // tap beside the items on the knob, which has no key, by the key on the
  // T-Encoder Pro.
  for (const [lane, device, port, label, ring, halfWidth] of [["knob", WAVESHARE_DEVICE, WAVESHARE_PORT, "360×360", "tap", 180], ["tenc", TENCODER_DEVICE, TENCODER_PORT, "390×390", "key", 195]]) {
    for (const [script, name, what, byRing, extra = []] of [
      ["hil/waveshare4v3b/status-screen.js", "status-screen", "the main page with no project, round"],
      ["hil/waveshare4v3b/test-pattern.js", "test-pattern", "the pattern, one finger, the long press back"],
      ["hil/settings-keyboard.js", "settings-keyboard", "a finger beside a key types it as it lands; the log names no key"],
      ["hil/settings-wifi-late.js", "settings-wifi-late", "no WiFi at boot: the settings, then the project"],
      ["hil/settings-wifi-away.js", "settings-wifi-away", "its WiFi not there: the search finds the others, the one picked is kept", true],
      ["hil/waveshare4v3b/settings-wifi.js", "settings-wifi", "the WiFi page by the ring: a wrong password kept the old network, with none back through the page", true],
      ["hil/waveshare4v3b/settings-mqtt.js", "settings-mqtt", "the MQTT page by the ring: a broker out of reach not taken, one set through the page", true],
      ["hil/waveshare4v3b/settings-display.js", "settings-display", "the Display page by the ring, Restart and Close", true],
      // K3: opened from the project, the PIN, the red line - as on the 4.3B.
      ["hil/waveshare4v3b/settings-open.js", "settings-open", "the button opens them (both ids), the hold only where there is none", true],
      ["hil/waveshare4v3b/settings-pin.js", "settings-pin", "the PIN by the ring: asked, locked after three, given, gone with a project without one", true],
      [["hil/test-interface.js", "usb-only"], "test-interface-usb-only", "on over USB, none over the network, off from the main page by the ring", true, ["--hold", `${halfWidth},60`]],
    ]) {
      step(lane, async () => {
        console.log(`
=== ${lane} ${name} (device: ${device}, port: ${port}) ===`)
        const exitCode = await run("node", [...[script].flat(), "--device", device, "--port", port, ...(byRing ? ["--ring", ring] : []), ...extra], { cwd: REPO_ROOT })
        summary.push({
          name: `${lane}-${name}`,
          status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
          detail: exitCode === 2 ? `device unreachable at ${device}, or no SCHALTLI_HOME_WIFI_PASSWORD` : exitCode === 0 ? `${what}, at ${label}` : `exit code ${exitCode} - see output above`,
        })
      }, { quick: true })
    }
  }

  // The device settings on the PaperS3 (tasks/device-settings-todo.md P1):
  // the main page with no project, black on white and no colour frame; the
  // test pattern with two fingers; a WiFi missing at boot. Before the MQTT
  // deploy check, as on the round boards (the erase takes the project).
  for (const [script, name, what, extra = []] of [
    ["hil/waveshare4v3b/status-screen.js", "status-screen", "the main page with no project, black on white, no frame"],
    ["hil/waveshare4v3b/test-pattern.js", "test-pattern", "the pattern, two fingers, the long press back"],
    ["hil/settings-keyboard.js", "settings-keyboard", "a finger beside a key types it as it lands; the log names no key", ["--still"]],
    ["hil/settings-wifi-late.js", "settings-wifi-late", "no WiFi at boot: the settings, then the project"],
    ["hil/settings-wifi-away.js", "settings-wifi-away", "its WiFi not there: the search finds the others, the one picked is kept"],
    // P2: the WiFi and MQTT pages, typed on its keyboard.
    ["hil/waveshare4v3b/settings-wifi.js", "settings-wifi", "a wrong password kept the old network, with none back through the page"],
    ["hil/waveshare4v3b/settings-mqtt.js", "settings-mqtt", "a broker out of reach not taken, one set through the page"],
    // P3: the Display page (the keyboard alone), opened from the project,
    // the PIN, the red line - the hold ten seconds in the top left quarter.
    ["hil/waveshare4v3b/settings-display.js", "settings-display", "the Display page with the keyboard alone, a deploy while open, Restart and Close"],
    ["hil/waveshare4v3b/settings-open.js", "settings-open", "the button opens them (both ids), the 10 s hold only where there is none"],
    ["hil/waveshare4v3b/settings-pin.js", "settings-pin", "the PIN asked, locked after three, given, gone with a project without one"],
    [["hil/test-interface.js", "usb-only"], "test-interface-usb-only", "on over USB, none over the network, off from the main page", ["--hold", "422,108", "--hold-ms", "11000"]],
  ]) {
    step("papers3", async () => {
      console.log(`
=== papers3 ${name} (device: ${PAPERS3_DEVICE}, port: ${PAPERS3_PORT}) ===`)
      const exitCode = await run("node", [...[script].flat(), "--device", PAPERS3_DEVICE, "--port", PAPERS3_PORT, ...extra], { cwd: REPO_ROOT })
      summary.push({
        name: `papers3-${name}`,
        status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
        detail: exitCode === 2 ? `device unreachable at ${PAPERS3_DEVICE}` : exitCode === 0 ? `${what}, at 960×540` : `exit code ${exitCode} - see output above`,
      })
    }, { quick: true })
  }

  // Separate from the orchestrator above because it covers a different code
  // path entirely: the orchestrator installs projects over HTTP
  // (POST /api/project) and never reaches DeployManager, so the MQTT deploy
  // flow - download, CRC verify, install, reboot - had no coverage at all.
  // Ran against the M5 Dial until that device was dropped on 2026-09-10,
  // then the knob only; since 2026-09-15 every board, with a project built
  // from its own DDF and checked by the screen it lists afterwards - the
  // 4.3B and PaperS3 had never been deployed to over MQTT by any test.
  // Produces no report of its own; it either passes or explains itself in
  // the output. Skips loudly on its own when the device is unreachable.
  for (const board of [
    { name: "knob", device: WAVESHARE_DEVICE },
    { name: "tenc", device: TENCODER_DEVICE },
    { name: "4v3b", device: WAVESHARE_4V3B_DEVICE },
    { name: "ws4", device: WAVESHARE_4_DEVICE },
    { name: "papers3", device: PAPERS3_DEVICE },
  ]) step(board.name, async () => {
    console.log(`\n=== MQTT project deploy (${board.name}, device: ${board.device}) ===`)
    const exitCode = await run("node", ["hil/deploy-check.js", "--device", board.device], { cwd: REPO_ROOT })
    summary.push({
      name: `${board.name}-deploy`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device, designer or MQTT broker unreachable (${board.device})`
          : exitCode === 0
            ? "every status to rebooting, back running exactly the deployed screen"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The commands to schaltli/cmnd/device/all reach every device on the
  // broker, so they wait for the lanes: a board going dark in the middle of
  // its own settings test failed that test (the first test:quick with them,
  // 2026-12-02).
  afterLanes(async () => {
    for (const board of [
      { name: "knob", device: WAVESHARE_DEVICE, port: WAVESHARE_PORT },
      { name: "tenc", device: TENCODER_DEVICE, port: TENCODER_PORT },
      { name: "4v3b", device: WAVESHARE_4V3B_DEVICE, port: WAVESHARE_4V3B_PORT },
      { name: "ws4", device: WAVESHARE_4_DEVICE, port: WAVESHARE_4_PORT },
      { name: "papers3", device: PAPERS3_DEVICE, port: PAPERS3_PORT },
      { name: "android" },
    ]) {
      console.log(`\n=== ${board.name} device-commands to all ===`)
      const exitCode = board.device
        ? await run("node", ["hil/device-commands.js", "--device", board.device, "--port", board.port, "--all"], { cwd: REPO_ROOT })
        : await run("node", ["hil/android/device-name.js", "--all"], { cwd: REPO_ROOT })
      summary.push({
        name: `${board.name}-device-commands-all`,
        status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
        detail: exitCode === 2 ? "device unreachable" : exitCode === 0 ? "display-off/on to all, restart to all ignored" : `exit code ${exitCode} - see output above`,
      })
    }
  }, { quick: true })

  // The device's own name and the commands to it (docs/2026-12-02-device-
  // name-and-commands.md, #87 and #88): after the deploy, so hello.project
  // names the project it left. name/set and its refusals, the hostname (hard
  // over USB, the router's DNS soft), another device online, the name typed
  // on the board; then display-off/on, dim, all, restart, a retained
  // restart, a rename moving the topics. The round boards type by the ring.
  for (const board of [
    { name: "knob", device: WAVESHARE_DEVICE, port: WAVESHARE_PORT, ring: "tap" },
    { name: "tenc", device: TENCODER_DEVICE, port: TENCODER_PORT, ring: "key" },
    { name: "4v3b", device: WAVESHARE_4V3B_DEVICE, port: WAVESHARE_4V3B_PORT },
    { name: "ws4", device: WAVESHARE_4_DEVICE, port: WAVESHARE_4_PORT },
    { name: "papers3", device: PAPERS3_DEVICE, port: PAPERS3_PORT },
  ]) {
    for (const [script, what, extra] of [
      ["hil/device-name.js", "the name: rules, hostname, another device, typed on the board, hello.project", board.ring ? ["--ring", board.ring] : []],
      ["hil/device-commands.js", "the commands: display, dim, restart, a retained restart, a rename (to all: after the lanes)", []],
      // docs/2026-12-06-night-screen.md: «Then» a screen, the touch that
      // only wakes, `idle`, «On wake» at a wake and at boot, a missing screen.
      ["hil/night-screen.js", "the night screen: idle, idle state, a touch wakes to the last screen, idle and display-off by command, On wake at wake and boot, a missing night screen", []],
    ]) {
      step(board.name, async () => {
        const short = path.basename(script, ".js")
        console.log(`\n=== ${board.name} ${short} (device: ${board.device}, port: ${board.port}) ===`)
        const exitCode = await run("node", [script, "--device", board.device, "--port", board.port, ...extra], { cwd: REPO_ROOT })
        summary.push({
          name: `${board.name}-${short}`,
          status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
          detail: exitCode === 2 ? `device unreachable at ${board.device}` : exitCode === 0 ? what : `exit code ${exitCode} - see output above`,
        })
      }, { quick: true })
    }
  }

  // Panel memory bandwidth on the 4.3B.
  //
  // Here because a wrong number about this board once became settled fact: a
  // swipe was measured, rejected as "the bus is full at 43ms a frame", and
  // written into a commit message and a source header. The floor is actually
  // 25ms, which only came out when the factory demo was flashed back and
  // visibly slid most of the screen. The firmware now carries the benchmark
  // permanently and this asserts it, so the next person inherits a measured
  // number instead of a story. Skips loudly on its own when the device is
  // absent, and produces no report - it passes or explains itself.
  for (const [lane, device, label] of RGB_BOARDS) step(lane, async () => {
    console.log(`\n=== Waveshare ${label} panel bandwidth (device: ${device}) ===`)
    {
      const exitCode = await run("node", ["hil/waveshare4v3b/panel-bandwidth.js", "--device", device], { cwd: REPO_ROOT })
      summary.push({
        name: `waveshare-${lane}-bandwidth`,
        status: exitCode === 0 ? "PASS" : "FAIL",
        detail: exitCode === 0 ? "frame floor and swipe-frame cost within bounds" : `exit code ${exitCode} - see output above`,
      })
    }
  })

  // The arc rasterizer's exact short cut, checked against the sampling it
  // replaces over geometries no installed project contains.
  //
  // Supersampling every pixel sixteen times was 185ms of a 312ms render; the
  // short cut recognises the ~92% of pixels that cannot disagree with
  // themselves and answers without sampling, which took the arc from 269ms
  // to 124ms with the screen byte-for-byte identical. The exactness rests on
  // a bound on how far a cross product can move across one pixel, and this
  // is what keeps that from being merely asserted.
  for (const [lane, device, label] of RGB_BOARDS) step(lane, async () => {
    console.log(`\n=== Waveshare ${label} arc rasterizer self-test (device: ${device}) ===`)
    {
      const exitCode = await run("node", ["hil/waveshare4v3b/arc-selftest.js", "--device", device], { cwd: REPO_ROOT })
      summary.push({
        name: `waveshare-${lane}-arc`,
        status: exitCode === 0 ? "PASS" : "FAIL",
        detail: exitCode === 0 ? "short cut and 16x sampling agree on every pixel" : `exit code ${exitCode} - see output above`,
      })
    }
  })

  // A value redrawn over a screen-sized icon - how a screen gets a picture
  // behind it since the background image went (designer #16). With the icon
  // over the image cache's size limit, every such redraw read the whole
  // 1.15 MB bitmap from flash: 1730 ms for a 240x60 value, measured
  // 2026-09-28; 8.7 ms since large images are cached in PSRAM and drawn only
  // where the clip is (designer #23). Installs its own project.
  for (const [lane, device, label] of RGB_BOARDS) step(lane, async () => {
    console.log(`\n=== Waveshare ${label} value over a screen-sized icon (device: ${device}) ===`)
    {
      const exitCode = await run("node", ["hil/waveshare4v3b/big-icon-redraw.js", "--device", device], { cwd: REPO_ROOT })
      summary.push({
        name: `waveshare-${lane}-big-icon`,
        status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 2
            ? `device unreachable at ${device}`
            : exitCode === 0
              ? "a value over a screen-sized icon redraws within its limit"
              : `exit code ${exitCode} - see output above`,
      })
    }
  })

  // The energy diagram moving (docs/2026-10-11-energy-diagram.md, decisions
  // 10 and 14; device contract 2.8): a Flow's dots and a Sankey's wave on the
  // glass and nowhere else, a tap no more than 20 % slower for them, and a
  // tap on a node opening its popup. Grew out of the spike, so the number
  // that decided the 4.3B moves stays a measured one. Installs its own screen.
  // The Camera against the fake camera (docs/2026-11-09-camera.md): rate, delay,
  // and every way a camera can fail. A board that does not declare it is skipped.
  // The Knob declares it since Checkpoint C (2026-11-10) and runs the same.
  for (const [lane, device, label] of [...RGB_BOARDS, ["knob", WAVESHARE_DEVICE, "knob"]]) step(lane, async () => {
    console.log(`
  === Waveshare ${label} camera (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/waveshare4v3b/camera.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `waveshare-${lane}-camera`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail: exitCode === 2 ? `unreachable at ${device}, or the board does not declare camera` : exitCode === 0 ? "rate, delay and every failure mode of the fake camera" : `exit code ${exitCode} - see output above`,
    })
  })

  for (const [lane, device, label] of RGB_BOARDS) step(lane, async () => {
    console.log(`
  === Waveshare ${label} energy diagram motion (device: ${device}) ===`)
    {
      const exitCode = await run("node", ["hil/waveshare4v3b/energy-diagram.js", "--device", device], { cwd: REPO_ROOT })
      summary.push({
        name: `waveshare-${lane}-energy-motion`,
        status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 2
            ? `device unreachable at ${device}`
            : exitCode === 0
              ? "dots and wave on the glass at >= 8 steps/s, a tap at most 20 % slower, a node's popup opens"
              : `exit code ${exitCode} - see output above`,
      })
    }
  })

  // The same on the knob (2026-10-12, tasks/energy-knob-papers3-plan.md K4):
  // dots and wave inside the diagram only, steps that hold the loop at most
  // 25 ms, a node's popup. Installs its own screen.
  step("knob", async () => {
    console.log(`
  === Waveshare knob energy diagram motion (device: ${WAVESHARE_DEVICE}) ===`)
    {
      const exitCode = await run("node", ["hil/waveshare/energy-diagram.js", "--device", WAVESHARE_DEVICE], { cwd: REPO_ROOT })
      summary.push({
        name: "waveshare-knob-energy-motion",
        status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 2
            ? `device unreachable at ${WAVESHARE_DEVICE}`
            : exitCode === 0
              ? "dots and wave on the glass at >= 8 steps/s, no step over 25 ms, a node's popup opens"
              : `exit code ${exitCode} - see output above`,
      })
    }
  })

  // A text's placeholder following its topic through the partial redraw
  // (docs/2026-10-05-placeholder-devices.md), on both boards that have one:
  // a text beside an object bound to the same topic kept its old value until
  // 2026-10-05, because only the bound object's rectangle was redrawn.
  // Installs its own project.
  for (const [name, device] of [["knob", WAVESHARE_DEVICE], ["tenc", TENCODER_DEVICE], ["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE]]) step(name, async () => {
    console.log(`
=== ${name} placeholder redraw (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/placeholder-redraw.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-placeholder-redraw`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}`
          : exitCode === 0
            ? "placeholder texts follow their topics through the partial redraw, 0 px"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // Live values and combined topics (docs/2026-10-07-live-values.md,
  // generation 1.4): three live values in a text, a threshold icon and an
  // icon on a combined topic two levels deep, from nothing arrived to a
  // change of only a combined topic's input - every picture 0 px, drawn as
  // regions on the boards that redraw parts. The PaperS3 always draws the
  // whole screen (--full). Installs its own project.
  for (const [name, device, extra] of [["knob", WAVESHARE_DEVICE, []], ["tenc", TENCODER_DEVICE, []], ["4v3b", WAVESHARE_4V3B_DEVICE, []], ["ws4", WAVESHARE_4_DEVICE, []], ["papers3", PAPERS3_DEVICE, ["--full"]]]) step(name, async () => {
    console.log(`
=== ${name} live values (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/live-value-redraw.js", "--device", device, ...extra], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-live-values`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}`
          : exitCode === 0
            ? "live values and combined topics follow their topics, 0 px"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The navigator (docs/2026-10-08-navigator.md, generation 1.5): a master's
  // strip over twelve screens, one hidden - start, tap, scroll, a swipe
  // beside it with the strip standing still, hidden screens skipped, a live
  // entry redrawn, 0 px. A board joins once it announces 1.5
  // (tasks/navigator-devices-todo.md). Installs its own project.
  // After the lanes, one board after the other: the navigator's light/dark
  // switch is checked by setting schaltli/state/theme, which every display
  // follows - beside the lanes it turned the others dark mid-check
  // (2026-10-13). Not in test:quick.
  for (const [name, device] of [["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE], ["papers3", PAPERS3_DEVICE]]) afterLanes(async () => {
    console.log(`
=== ${name} navigator (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/navigator.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-navigator`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}`
          : exitCode === 0
            ? "the navigator: start, tap, scroll, still while swiping, hidden skipped, live entry, 0 px"
            : `exit code ${exitCode} - see output above`,
      lane: name,
    })
  })

  // A swipe on the phone across which the theme changes
  // (hil/android/swipe-interrupted.js, 2026-12-30). After the lanes as the
  // navigator above, for the same reason: it sets schaltli/state/theme.
  afterLanes(async () => {
    console.log("\n=== android swipe interrupted ===")
    const exitCode = await run("node", ["hil/android/swipe-interrupted.js"], { cwd: REPO_ROOT })
    summary.push({
      name: "android-swipe-interrupted",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? "no phone with its test interface on"
          : exitCode === 0
            ? "the theme changed in the middle of a swipe: one screen, whole, and the next swipe works"
            : `exit code ${exitCode} - see output above`,
      lane: "android",
    })
  })

  // The install gate (2026-11-01): a project whose deviceId cannot be read is
  // refused before /PROJECT is touched, as one for another device is. Until
  // then "could not read" passed as "names no device", and the 4.3B under
  // load installed a project for another device.
  for (const [name, device] of [["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE], ["knob", WAVESHARE_DEVICE], ["tenc", TENCODER_DEVICE], ["papers3", PAPERS3_DEVICE]]) step(name, async () => {
    console.log(`
=== ${name} install gate (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/install-gate.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-install-gate`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}`
          : exitCode === 0
            ? "an unreadable project and one for another device refused at the gate, no restart"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // Popups (docs/2026-10-06-popup-screens.md): opened by a tap, the screen
  // underneath set back, the popup's controls working, closed by a tap beside
  // it, a swipe and its own button - each time back to the screen exactly.
  // A board joins this list once it announces generation 1.3 (tasks/
  // popup-screens-todo.md, Tasks 12-14).
  for (const [name, device] of [["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE], ["knob", WAVESHARE_DEVICE], ["tenc", TENCODER_DEVICE], ["papers3", PAPERS3_DEVICE]]) step(name, async () => {
    console.log(`
=== ${name} popups (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/popup.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-popups`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}`
          : exitCode === 0
            ? "popups open, work and close; the screen underneath comes back exactly"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The screen graph (docs/2026-10-17-screen-graph.md, device contract 2.10):
  // a history below its page comes up from below, the navigator's way back
  // and a swipe down return, next goes on in the row past a hidden screen,
  // an own swipe cuts its neighbour off - pull tabs and all at 0 px. Skipped
  // where the board does not declare screen-graph yet. Installs its own project.
  for (const [name, device] of [["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE], ["knob", WAVESHARE_DEVICE], ["tenc", TENCODER_DEVICE], ["papers3", PAPERS3_DEVICE]]) step(name, async () => {
    console.log(`
=== ${name} screen graph (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/screen-graph.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-screen-graph`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}, or no screen-graph yet`
          : exitCode === 0
            ? "up to the history and back, the way back, the row past a hidden screen, pull tabs at 0 px"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // Local topics (docs/2026-10-13-local-topics.md, device contract 2.9): a
  // topic the board keeps itself - its initial value, a tap applied at once
  // and never published, a real topic of its name not heard, nothing kept
  // over a restart. The knob and the 4.3B also as a pair: each its own value.
  // Installs its own project.
  const localTopics = async (name, device, pair) => {
    console.log(`
=== ${name} local topics (device: ${device}${pair ? `, pair ${pair}` : ""}) ===`)
    const exitCode = await run("node", ["hil/local-topics.js", "--device", device, ...(pair ? ["--pair", pair] : [])], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-local-topics`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}${pair ? ` or ${pair}` : ""}`
          : exitCode === 0
            ? `initial value, a tap kept on the board and never published, the broker's topic of that name not heard, nothing kept over a restart${pair ? "; the pair holds its own values" : ""}`
            : `exit code ${exitCode} - see output above`,
    })
  }
  for (const [name, device] of [["knob", WAVESHARE_DEVICE], ["tenc", TENCODER_DEVICE], ["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE], ["papers3", PAPERS3_DEVICE]]) {
    step(name, () => localTopics(name, device, null), { quick: true })
  }
  // The display's own battery (docs/2026-12-29-device-battery.md, contract
  // 2.18): the prebuilt fed with made-up values, gone with no battery, never
  // written, never on the broker. The boards that measure one. Installs its
  // own project.
  for (const [name, device, extra] of [["ws4", WAVESHARE_4_DEVICE, []], ["papers3", PAPERS3_DEVICE, ["--built-in"]]]) step(name, async () => {
    console.log(`
=== ${name} display battery (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/device-battery.js", "--device", device, ...extra], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-display-battery`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}`
          : exitCode === 0
            ? "the prebuilt shows made-up values as in the designer, nothing with no battery, nothing on the broker"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })
  // The charts' history (tasks/charts-firmware-plan.md F3): a board holds
  // the shown screen's and no other, the recorder's clock and days. Lays a
  // recorder's retained topics on the bench's broker; skipped where a real
  // recorder records there. Installs its own project.
  const chartsHistory = async (name, device) => {
    console.log(`
=== ${name} charts' history (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/charts-history.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-charts-history`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}, or a recorder records on the broker`
          : exitCode === 0
            ? "the shown screen's history held, let go on another screen, the recorder's clock and days"
            : `exit code ${exitCode} - see output above`,
    })
  }
  // A chart drawn as the designer draws it (tasks/charts-firmware-plan.md
  // F4, F5): the same history and clock on the broker and in test-render,
  // 0 px apart.
  const chartsDraw = async (name, device) => {
    console.log(`
=== ${name} chart drawn (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/charts-draw.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-charts-draw`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}, or a recorder records on the broker`
          : exitCode === 0
            ? "a line, a band, a zone, a legend and the NowPoint as the designer draws them, 0 px"
            : `exit code ${exitCode} - see output above`,
    })
  }
  // A board's range changed by a button, the knob's ring, a pinch and a drag
  // on a scrolling chart (F6), read from the view the board reports.
  const chartsActions = async (name, device) => {
    console.log(`
=== ${name} chart time range (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/charts-actions.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-charts-actions`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}, or a recorder records on the broker`
          : exitCode === 0
            ? "set-range on a button, the ring, a pinch and a drag through time as the designer's preview"
            : `exit code ${exitCode} - see output above`,
    })
  }
  // All three lay and clear the recorder's retained topics on the one
  // broker, so one lane at a time: in parallel, one lane's clearing took
  // another's clock away and its presence made the others skip (2026-10-29).
  for (const [name, device] of [["knob", WAVESHARE_DEVICE], ["tenc", TENCODER_DEVICE], ["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE], ["papers3", PAPERS3_DEVICE]]) {
    step(name, () => exclusively("history-broker", () => chartsHistory(name, device)), { quick: true })
    step(name, () => exclusively("history-broker", () => chartsDraw(name, device)), { quick: true })
    step(name, () => exclusively("history-broker", () => chartsActions(name, device)), { quick: true })
  }
  // The board's clock (tasks/clock-todo.md C2): pinned and unpinned through
  // the test interface, set from schaltli/clock, asking on
  // schaltli/clock/get. One lane at a time: the ask check listens for any
  // board's request on the one broker.
  const clockSync = async (name, device) => {
    console.log(`
=== ${name} clock (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/clock-sync.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-clock-sync`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}, or a firmware without the clock`
          : exitCode === 0
            ? "pinned time and no time, set from schaltli/clock, a payload without offset dropped, asks on schaltli/clock/get"
            : `exit code ${exitCode} - see output above`,
    })
  }
  for (const [name, device] of [["knob", WAVESHARE_DEVICE], ["tenc", TENCODER_DEVICE], ["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE], ["papers3", PAPERS3_DEVICE]]) {
    step(name, () => exclusively("clock-broker", () => clockSync(name, device)), { quick: true })
  }
  // A Clock drawn as the designer draws it (tasks/clock-todo.md C7): the
  // board's time pinned, the same time in test-render, 0 px apart; and with no
  // time. Pinned on the board itself, so no lane waits for another.
  const clockDraw = async (name, device) => {
    console.log(`
=== ${name} clock drawn (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/clock-draw.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-clock-draw`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}, or it does not declare clock`
          : exitCode === 0
            ? "Modern, VFD and Text at a pinned time with their date, and without a time, as the designer draws them, 0 px"
            : `exit code ${exitCode} - see output above`,
    })
  }
  for (const [name, device] of [["knob", WAVESHARE_DEVICE], ["tenc", TENCODER_DEVICE], ["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE], ["papers3", PAPERS3_DEVICE]]) {
    step(name, () => clockDraw(name, device), { quick: true })
  }
  // Two boards at once, so after their lanes.
  afterLanes(() => localTopics("pair", WAVESHARE_DEVICE, WAVESHARE_4V3B_DEVICE))

  // A text field typed on the board's own keyboard (tasks/ha-text-plan.md,
  // F3): de-CH and de-DE, max, min, Cancel - each key pressed where
  // /api/keyboard says it lies. Installs its own project; skipped on a
  // firmware without the keyboard.
  for (const [name, device] of [["knob", WAVESHARE_DEVICE], ["tenc", TENCODER_DEVICE], ["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE], ["papers3", PAPERS3_DEVICE]]) step(name, async () => {
    console.log(`
=== ${name} text field (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/text-field.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-text-field`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}, or no keyboard yet`
          : exitCode === 0
            ? "the keyboard opens on the field's text; «Grüezi 1» (de-CH) and «Straße» (de-DE) typed and sent; max, min and Cancel kept"
            : `exit code ${exitCode} - see output above`,
    })
  })

  // A time field set on the board's own picker (tasks/ha-time-plan.md, F2):
  // wheels dragged and flicked on the 4.3B and the knob, buttons on the
  // PaperS3, 06:45:00 sent, Cancel sending nothing - each part worked where
  // /api/picker says it lies. Installs its own project.
  for (const [name, device] of [["knob", WAVESHARE_DEVICE], ["tenc", TENCODER_DEVICE], ["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE], ["papers3", PAPERS3_DEVICE]]) step(name, async () => {
    console.log(`
=== ${name} time field (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/time-field.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-time-field`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}, or no picker yet`
          : exitCode === 0
            ? "the picker opens on the field's time on the step; set to 06:45 and sent as 06:45:00; Cancel sends nothing"
            : `exit code ${exitCode} - see output above`,
    })
  })

  // Scaled values (device contract 2.11, tasks/ha-templates-stage2-plan.md
  // H1): a scaled topic the board computes, and a slider publishing through
  // its write format. Installs its own project.
  const scaledValues = async (name, device) => {
    console.log(`
=== ${name} scaled values (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/scaled-values.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-scaled-values`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}, or no scaled-values yet`
          : exitCode === 0
            ? "the scaled topic computed on the board, none for a non-number, a set level published through its write format"
            : `exit code ${exitCode} - see output above`,
    })
  }
  for (const [name, device] of [["knob", WAVESHARE_DEVICE], ["tenc", TENCODER_DEVICE], ["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE], ["papers3", PAPERS3_DEVICE]]) {
    step(name, () => scaledValues(name, device), { quick: true })
  }

  // A styled needle swinging (designer docs/2026-11-23-instrument-styles.md,
  // tasks/instrument-styles-todo.md I9): frames per second, an answering
  // board meanwhile, and a rest pixel-identical to motion direct. Not on the
  // PaperS3, which moves nothing. Installs its own project.
  const instrumentMotion = async (name, device) => {
    console.log(`
=== ${name} instrument motion (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/waveshare4v3b/instrument-motion.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `${name}-instrument-motion`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}, or no instrument motion yet`
          : exitCode === 0
            ? "a 400 px fuel gauge swings 0 to 100 at the board's frame rate, the board answers, and rests on the motion-direct picture"
            : `exit code ${exitCode} - see output above`,
    })
  }
  for (const [name, device] of [["knob", WAVESHARE_DEVICE], ["tenc", TENCODER_DEVICE], ["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE]]) {
    step(name, () => instrumentMotion(name, device), { quick: true })
  }

  // The app's test interface wants its password too (port 8080), found by
  // its retained test-interface topic (hil/android/phone.js).
  step("android", async () => {
    console.log("\n=== android test interface password ===")
    let exitCode = 2
    try {
      const { base } = await require("./android/phone").phone()
      exitCode = await run("node", ["hil/test-interface.js", "check", "--device", new URL(base).host], { cwd: REPO_ROOT })
    } catch (err) {
      console.warn(`SKIPPED - ${err.message}`)
    }
    summary.push({
      name: "android-test-interface",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? "no phone with its test interface on (node hil/android/test-interface.js on)"
          : exitCode === 0
            ? "refused without the password and with a wrong one, answered with it"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The test interface wants its password (contract §6, #70): refused
  // without it and with a wrong one, answered with HIL_PASSWORD.
  for (const [name, device] of [["knob", WAVESHARE_DEVICE], ["tenc", TENCODER_DEVICE], ["4v3b", WAVESHARE_4V3B_DEVICE], ["ws4", WAVESHARE_4_DEVICE], ["papers3", PAPERS3_DEVICE]]) {
    step(name, async () => {
      console.log(`
=== ${name} test interface password (device: ${device}) ===`)
      const exitCode = await run("node", ["hil/test-interface.js", "check", "--device", device], { cwd: REPO_ROOT })
      summary.push({
        name: `${name}-test-interface`,
        status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 2
            ? `device unreachable at ${device} - switched on? node hil/test-interface.js on`
            : exitCode === 0
              ? "refused without the password and with a wrong one, answered with it"
              : `exit code ${exitCode} - see output above`,
      })
    }, { quick: true })
  }

  // On over USB only (tasks/device-settings-todo.md F7a, decision 15): on
  // over USB, no switch over the network, off from the settings' main page,
  // on again over USB.
  step("4v3b", async () => {
    console.log(`
=== 4v3b test interface on over USB only (device: ${WAVESHARE_4V3B_DEVICE}, port: ${WAVESHARE_4V3B_PORT}) ===`)
    const exitCode = await run("node", ["hil/test-interface.js", "usb-only", "--device", WAVESHARE_4V3B_DEVICE, "--port", WAVESHARE_4V3B_PORT], { cwd: REPO_ROOT })
    summary.push({
      name: "4v3b-test-interface-usb-only",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `no answer over USB on ${WAVESHARE_4V3B_PORT}, or the board not back on ${WAVESHARE_4V3B_DEVICE}`
          : exitCode === 0
            ? "on over USB, no route over the network, off from the main page's red line, on again"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The status screen (tasks/device-settings-todo.md F3, issue #80): with no
  // project the board shows its settings' main page - the lines, the colour
  // frame - and MQTT turns red with the broker out of reach, green again with
  // it back. Erases the board's project: the steps after it install their own.
  step("4v3b", async () => {
    console.log(`
=== 4v3b status screen (device: ${WAVESHARE_4V3B_DEVICE}, port: ${WAVESHARE_4V3B_PORT}) ===`)
    const exitCode = await run("node", ["hil/waveshare4v3b/status-screen.js", "--device", WAVESHARE_4V3B_DEVICE, "--port", WAVESHARE_4V3B_PORT], { cwd: REPO_ROOT })
    summary.push({
      name: "4v3b-status-screen",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${WAVESHARE_4V3B_DEVICE}`
          : exitCode === 0
            ? "no project: the settings' main page, its lines and colour frame; MQTT red out of reach, green back"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The test pattern (tasks/device-settings-todo.md F4): opened from the
  // status screen over USB, its parts where the layout says, three fingers
  // drawn at once and held without closing it, a tap staying, a long press back.
  step("4v3b", async () => {
    console.log(`
=== 4v3b test pattern (device: ${WAVESHARE_4V3B_DEVICE}, port: ${WAVESHARE_4V3B_PORT}) ===`)
    const exitCode = await run("node", ["hil/waveshare4v3b/test-pattern.js", "--device", WAVESHARE_4V3B_DEVICE, "--port", WAVESHARE_4V3B_PORT], { cwd: REPO_ROOT })
    summary.push({
      name: "4v3b-test-pattern",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${WAVESHARE_4V3B_DEVICE}`
          : exitCode === 0
            ? "bars, ramps, greys and the old boxes in place; three fingers drawn and held; a tap stays, a long press goes back"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The WiFi page (tasks/device-settings-todo.md F5): a wrong password keeps
  // the old network; with its WiFi forgotten the board opens no access point
  // and gets back on its network through the page alone, typed over USB. A
  // board an earlier run left with no WiFi is joined through the page first.
  // Taken along to another place (#96): the WiFi it knows is not there.
  step("4v3b", async () => {
    console.log(`
=== 4v3b away from its WiFi (device: ${WAVESHARE_4V3B_DEVICE}, port: ${WAVESHARE_4V3B_PORT}) ===`)
    const exitCode = await run("node", ["hil/settings-wifi-away.js", "--device", WAVESHARE_4V3B_DEVICE, "--port", WAVESHARE_4V3B_PORT], { cwd: REPO_ROOT })
    summary.push({
      name: "4v3b-settings-wifi-away",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${WAVESHARE_4V3B_DEVICE}, or no SCHALTLI_HOME_WIFI_PASSWORD`
          : exitCode === 0
            ? "its WiFi not there: the search finds the others, the one picked is kept"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  step("4v3b", async () => {
    console.log(`
=== 4v3b WiFi page (device: ${WAVESHARE_4V3B_DEVICE}, port: ${WAVESHARE_4V3B_PORT}) ===`)
    const exitCode = await run("node", ["hil/waveshare4v3b/settings-wifi.js", "--device", WAVESHARE_4V3B_DEVICE, "--port", WAVESHARE_4V3B_PORT], { cwd: REPO_ROOT })
    summary.push({
      name: "4v3b-settings-wifi",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${WAVESHARE_4V3B_DEVICE}, or no SCHALTLI_HOME_WIFI_PASSWORD`
          : exitCode === 0
            ? "a wrong password kept the old network; with none, no access point, and back through the page alone"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The MQTT page (tasks/device-settings-todo.md F6): a broker out of reach
  // is not taken, the old one kept; a board with none gets one through the
  // page alone, without a restart.
  step("4v3b", async () => {
    console.log(`
=== 4v3b MQTT page (device: ${WAVESHARE_4V3B_DEVICE}, port: ${WAVESHARE_4V3B_PORT}) ===`)
    const exitCode = await run("node", ["hil/waveshare4v3b/settings-mqtt.js", "--device", WAVESHARE_4V3B_DEVICE, "--port", WAVESHARE_4V3B_PORT], { cwd: REPO_ROOT })
    summary.push({
      name: "4v3b-settings-mqtt",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${WAVESHARE_4V3B_DEVICE}`
          : exitCode === 0
            ? "a broker out of reach not taken, the old one kept; one set through the page, no restart"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The Display page, «Restart» and «Close» (tasks/device-settings-todo.md
  // F7): the hold opens the settings over a project, each Display choice is
  // saved and in effect at the tap, a deploy while open is shown on «Close»,
  // the display going dark closes them, «Restart» restarts onto the project.
  step("4v3b", async () => {
    console.log(`
=== 4v3b Display page, Restart, Close (device: ${WAVESHARE_4V3B_DEVICE}, port: ${WAVESHARE_4V3B_PORT}) ===`)
    const exitCode = await run("node", ["hil/waveshare4v3b/settings-display.js", "--device", WAVESHARE_4V3B_DEVICE, "--port", WAVESHARE_4V3B_PORT], { cwd: REPO_ROOT })
    summary.push({
      name: "4v3b-settings-display",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${WAVESHARE_4V3B_DEVICE}`
          : exitCode === 0
            ? "the hold opens them; Display choices saved at the tap; a deploy while open shown on Close; dark closes; Restart onto the project"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The panel reset at boot and at every wake from dark (#94,
  // tasks/panel-reset-plan.md): one pulse per wake over 25 cycles in each
  // mode that drops DISP, none failed, no restart.
  step("4v3b", async () => {
    console.log(`
=== 4v3b panel reset over many wakes (device: ${WAVESHARE_4V3B_DEVICE}, port: ${WAVESHARE_4V3B_PORT}) ===`)
    const exitCode = await run("node", ["hil/waveshare4v3b/wake-cycles.js", "--device", WAVESHARE_4V3B_DEVICE, "--port", WAVESHARE_4V3B_PORT], { cwd: REPO_ROOT })
    summary.push({
      name: "4v3b-wake-cycles",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${WAVESHARE_4V3B_DEVICE}, or no panel reset line`
          : exitCode === 0
            ? "pulsed at boot; one reset per wake over 25 cycles in Normal and Panel restart, none failed, no restart; none under Keep backlight"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // Opened from the project (tasks/device-settings-todo.md F8): the DDF
  // declares device-settings; «Open device settings» and the old
  // goto-setup-mode open them; the hold only in a project with neither.
  step("4v3b", async () => {
    console.log(`
=== 4v3b settings opened from the project (device: ${WAVESHARE_4V3B_DEVICE}, port: ${WAVESHARE_4V3B_PORT}) ===`)
    const exitCode = await run("node", ["hil/waveshare4v3b/settings-open.js", "--device", WAVESHARE_4V3B_DEVICE, "--port", WAVESHARE_4V3B_PORT], { cwd: REPO_ROOT })
    summary.push({
      name: "4v3b-settings-open",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${WAVESHARE_4V3B_DEVICE}`
          : exitCode === 0
            ? "the button opens them (both ids), the hold does nothing there; with no button the hold opens them"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The device settings on the 4" (tasks/device-settings-todo.md F10): the
  // 4.3B's scripts, the board, its device id and its panel read from its DDF.
  for (const [script, name] of [
    ["hil/waveshare4v3b/status-screen.js", "status-screen"],
    ["hil/waveshare4v3b/test-pattern.js", "test-pattern"],
    ["hil/settings-keyboard.js", "settings-keyboard"],
    ["hil/settings-wifi-away.js", "settings-wifi-away"],
    ["hil/waveshare4v3b/settings-wifi.js", "settings-wifi"],
    ["hil/waveshare4v3b/settings-mqtt.js", "settings-mqtt"],
    ["hil/waveshare4v3b/settings-display.js", "settings-display"],
    ["hil/waveshare4v3b/settings-open.js", "settings-open"],
    ["hil/waveshare4v3b/settings-pin.js", "settings-pin"],
  ]) {
    step("ws4", async () => {
      console.log(`
=== ws4 ${name} (device: ${WAVESHARE_4_DEVICE}, port: ${WAVESHARE_4_PORT}) ===`)
      const exitCode = await run("node", [script, "--device", WAVESHARE_4_DEVICE, "--port", WAVESHARE_4_PORT], { cwd: REPO_ROOT })
      summary.push({
        name: `ws4-${name}`,
        status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
        detail: exitCode === 2 ? `device unreachable at ${WAVESHARE_4_DEVICE}` : exitCode === 0 ? "as on the 4.3B, at 480×480" : `exit code ${exitCode} - see output above`,
      })
    }, { quick: true })
  }
  step("ws4", async () => {
    console.log(`
=== ws4 test interface on over USB only (device: ${WAVESHARE_4_DEVICE}, port: ${WAVESHARE_4_PORT}) ===`)
    const exitCode = await run("node", ["hil/test-interface.js", "usb-only", "--device", WAVESHARE_4_DEVICE, "--port", WAVESHARE_4_PORT, "--hold", "440,440"], { cwd: REPO_ROOT })
    summary.push({
      name: "ws4-test-interface-usb-only",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail: exitCode === 2 ? `no answer over USB on ${WAVESHARE_4_PORT}` : exitCode === 0 ? "on over USB, none over the network, off from the main page" : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The settings PIN (tasks/device-settings-todo.md F9): asked first, three
  // wrong lock it a minute, the right one opens them, a project without one
  // removes it. About two minutes, one of them the lock.
  step("4v3b", async () => {
    console.log(`
=== 4v3b settings PIN (device: ${WAVESHARE_4V3B_DEVICE}, port: ${WAVESHARE_4V3B_PORT}) ===`)
    const exitCode = await run("node", ["hil/waveshare4v3b/settings-pin.js", "--device", WAVESHARE_4V3B_DEVICE, "--port", WAVESHARE_4V3B_PORT], { cwd: REPO_ROOT })
    summary.push({
      name: "4v3b-settings-pin",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${WAVESHARE_4V3B_DEVICE}`
          : exitCode === 0
            ? "asked first, locked after three wrong (also when reopened), the right one after the minute, gone with a project without one"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // Touch over USB (tasks/device-settings-todo.md F2): a tap over the serial
  // port comes down and up where /api/touch's does, five fingers hold, a
  // release lifts them - how HIL drives a first setup, before any network.
  step("4v3b", async () => {
    console.log(`
=== 4v3b touch over USB (port: ${WAVESHARE_4V3B_PORT}) ===`)
    const exitCode = await run("node", ["hil/usb-touch.js", "check", "--port", WAVESHARE_4V3B_PORT, "--device", WAVESHARE_4V3B_DEVICE], { cwd: REPO_ROOT })
    summary.push({
      name: "4v3b-usb-touch",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `nothing on ${WAVESHARE_4V3B_PORT}`
          : exitCode === 0
            ? "a tap over USB lands where /api/touch's does; five fingers held, released"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The 4.3B's pixel clock against its own WiFi. At Waveshare's 16 MHz the
  // RGB bus slowed the board's radio to 20-30 KB/s for minutes at a time
  // (2026-09-14); the firmware now defaults to 12. Measured, not remembered,
  // because which clock is kind depends on the access point's channel.
  // After the lanes: it measures the WiFi, and every other board pulling
  // snapshots at the same time made 12 MHz look no kinder than 16 (319 vs
  // 301 KB/s, 2026-10-14) while alone it was 783 vs 661.
  for (const [lane, device, label, compare] of RGB_BOARDS) afterLanes(async () => {
    console.log(`\n=== Waveshare ${label} pixel clock vs WiFi (device: ${device}) ===`)
    {
      const exitCode = await run("node", ["hil/waveshare4v3b/pixel-clock-radio.js", "--device", device, ...compare], { cwd: REPO_ROOT })
      summary.push({
        name: `waveshare-${lane}-pixel-clock`,
        status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 2
            ? `device unreachable at ${device}`
            : exitCode === 0
              ? "default clock moves snapshots clearly faster than 16 MHz"
              : `exit code ${exitCode} - see output above`,
      })
    }
  })

  // The setup hold's countdown on the RGB boards: it fits the panel (its
  // second line ran off the 4"'s 480, 2026-10-31) and lights a dark one.
  // Until 2026-11-28 this step was the access point's setup screen and its
  // QR code too, gone with the access point (docs/2026-11-18-device-settings.md
  // decision 1). Draws it through a debug hook and puts the project back.
  for (const [lane, device, label] of RGB_BOARDS) step(lane, async () => {
    console.log(`\n=== Waveshare ${label} setup hold countdown (device: ${device}) ===`)
    {
      const exitCode = await run("node", ["hil/waveshare4v3b/hold-countdown.js", "--device", device], { cwd: REPO_ROOT })
      summary.push({
        name: `waveshare-${lane}-hold-countdown`,
        status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 2
            ? `device unreachable at ${device}`
            : exitCode === 0
              ? "the countdown fits the panel and lights a dark one"
              : `exit code ${exitCode} - see output above`,
      })
    }
  })

  // The settings' restart count (#86): a panic on purpose is counted, the
  // board comes back, and the main page names the crash's place in the
  // firmware's code (settings/RestartLog.h).
  for (const [lane, device, label] of RGB_BOARDS) step(lane, async () => {
    console.log(`\n=== Waveshare ${label} restart counts (device: ${device}) ===`)
    const exitCode = await run("node", ["hil/waveshare4v3b/restart-counts.js", "--device", device], { cwd: REPO_ROOT })
    summary.push({
      name: `waveshare-${lane}-restart-counts`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${device}`
          : exitCode === 0
            ? "a panic counted, the board back, the crash's address in the firmware's code"
            : `exit code ${exitCode} - see output above`,
    })
  })

  // The pinch proof of concept (docs/2026-10-16-charts.md, decision 15):
  // two posted fingers drawn together, apart and side by side, told apart
  // and never paging.
  for (const [lane, device, label] of RGB_BOARDS) step(lane, async () => {
    console.log(`\n=== Waveshare ${label} pinch (device: ${device}) ===`)
    {
      const exitCode = await run("node", ["hil/waveshare4v3b/pinch.js", "--device", device], { cwd: REPO_ROOT })
      summary.push({
        name: `waveshare-${lane}-pinch`,
        status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 2
            ? `device unreachable at ${device}`
            : exitCode === 0
              ? "pinch in, pinch out and a two-finger drag told apart, none paged"
              : `exit code ${exitCode} - see output above`,
      })
    }
  })

  // Pixel parity for the 4.3B.
  //
  // The permanent form of a comparison run by hand on 2026-09-10, which
  // found two real bugs in its first hour: a button label centred two pixels
  // off in the designer's preview, and a snapshot that served the screen a
  // swipe had just left. Neither was visible to anyone looking at the panel.
  //
  // --rebake, so the run measures the firmware rather than the age of the
  // deployed bake. Without it the first run reported 714 differing pixels,
  // 564 of which were simply a project exported before the designer's
  // renderer last changed. It re-exports what is installed and puts it back,
  // which is a write to the device - deliberate, and the reason this step
  // needs the device to be one you are willing to deploy to.
  // Conformance: the device publishes a declaration of itself - which object
  // types it supports, where its endpoints are, how big its screen is - and
  // this holds it to that declaration.
  //
  // The step above compares whatever project happens to be installed, so
  // which types it covers is an accident of what the board is doing that day.
  // This one covers every type the DDF claims. It found two disagreements
  // nothing had ever exercised on this renderer the first time it ran - see
  // hil/README.md.
  //
  // Runs against the 4.3B because that is where it was proven. It takes a
  // device argument and nothing else, so pointing it at another board is a
  // one-line change once that board's DDF declares a testInterface.
  for (const [lane, device, label] of RGB_BOARDS) step(lane, async () => {
    console.log(`\n=== conformance (device: ${device}) ===`)
    // The 4.3B's keeps the name and folder it always had.
    const report = lane === "ws4" ? "conformance/report-ws4" : "conformance/report"
    const name = lane === "ws4" ? "ws4-conformance" : "conformance"
    {
      const reachable = (await httpGetStatus(`http://${device}/snapshot.bmp`)) === 200
      if (!reachable) {
        console.warn(`SKIPPED - device not reachable at http://${device}/snapshot.bmp`)
        summary.push({
          name,
          status: "SKIPPED",
          detail: `device unreachable at ${device}`,
          report: `hil/${report}/index.html`,
        })
      } else {
        clearResults(path.join(__dirname, report))
        const exitCode = await run("node", ["hil/conformance/run.js", "--device", device, "--report", path.join(__dirname, report)], {
          cwd: REPO_ROOT,
        })
        const results = readResults(path.join(__dirname, report))
        if (!results) {
          summary.push({
            name,
            status: "FAIL",
            detail: `crashed (exit code ${exitCode}) - see output above`,
            report: `hil/${report}/index.html`,
          })
        } else {
          // A type whose look the designer has changed ahead of the firmware is
          // excused by the run itself (conformance/run.js's PENDING_FIRMWARE) and
          // carries the flag here - counting it again would report a failure the
          // run deliberately did not.
          const counted = results.filter((r) => !r.pendingFirmware)
          const pending = [...new Set(results.filter((r) => r.pendingFirmware).map((r) => r.screenName))]
          const passed = counted.filter((r) => r.pass).length
          const types = [...new Set(counted.map((r) => r.screenName))].length
          const failingTypes = [...new Set(counted.filter((r) => !r.pass).map((r) => r.screenName))]
          const waiting = pending.length > 0 ? `; pending firmware: ${pending.join(", ")}` : ""
          summary.push({
            name,
            status: passed === counted.length ? "PASS" : "FAIL",
            detail:
              passed === counted.length
                ? `${types} object type(s), ${passed}/${counted.length} cases${waiting}`
                : `${failingTypes.join(", ")} differ - ${passed}/${counted.length} cases${waiting}`,
            report: `hil/${report}/index.html`,
          })
        }
      }
    }
  }, { quick: true })

  // The PaperS3 against the styled instruments in grey (docs/2026-11-23-
  // instrument-styles.md, decision 6): gauge and bar, flat and every style,
  // each face dithered to sixteen greys, the needle grey. Not every type -
  // e-paper is slow, and the rest of its drawing has its own steps.
  step("papers3", async () => {
    console.log(`\n=== PaperS3 instruments in grey (device: ${PAPERS3_DEVICE}) ===`)
    const report = "conformance/report-papers3"
    const reachable = (await httpGetStatus(`http://${PAPERS3_DEVICE}/snapshot.bmp`)) === 200
    if (!reachable) {
      summary.push({ name: "papers3-instruments", status: "SKIPPED", detail: `device unreachable at ${PAPERS3_DEVICE}`, report: `hil/${report}/index.html` })
      return
    }
    clearResults(path.join(__dirname, report))
    const exitCode = await run("node", ["hil/conformance/run.js", "--device", PAPERS3_DEVICE, "--report", path.join(__dirname, report), "--only", "gauge,bar"], { cwd: REPO_ROOT })
    const results = readResults(path.join(__dirname, report))
    const passed = results ? results.filter((r) => r.pass).length : 0
    summary.push({
      name: "papers3-instruments",
      status: results && passed === results.length && exitCode === 0 ? "PASS" : "FAIL",
      detail: results ? `gauge, bar and every style in grey, ${passed}/${results.length} cases` : `crashed (exit code ${exitCode}) - see output above`,
      report: `hil/${report}/index.html`,
    })
  })

  for (const [lane, device, label] of RGB_BOARDS) step(lane, async () => {
    console.log(`\n=== Waveshare ${label} pixel parity (device: ${device}) ===`)
    const report = lane === "ws4" ? "waveshare4/report" : "waveshare4v3b/report"
    {
      const reachable = (await httpGetStatus(`http://${device}/snapshot.bmp`)) === 200
      if (!reachable) {
        console.warn(`SKIPPED - device not reachable at http://${device}/snapshot.bmp (set HIL_device to override)`)
        summary.push({ name: `waveshare-${lane}-HIL`, status: "SKIPPED", detail: `device unreachable at ${device}`, report: `hil/${report}/index.html` })
      } else {
        clearResults(path.join(__dirname, report))
        // The orchestrator compares the project the board carries, read back
        // from its recovery copy - and the settings steps above erase the
        // project over USB, the copy with it ("the device has no recovery
        // copy", the 4.3B and the 4" alike, 2026-12-05). A deploy through the
        // designer leaves one again, as the MQTT deploy check early in the
        // lane did before those steps came.
        await run("node", ["hil/deploy-check.js", "--device", device], { cwd: REPO_ROOT })
        const exitCode = await run("node", ["hil/waveshare4v3b/orchestrator.js", "--device", device, "--rebake", "--dark", "--report", path.join(__dirname, report)], { cwd: REPO_ROOT })
        const results = readResults(path.join(__dirname, report))
        if (!results) {
          summary.push({ name: `waveshare-${lane}-HIL`, status: "FAIL", detail: `crashed (exit code ${exitCode}) - see output above`, report: `hil/${report}/index.html` })
        } else {
          const passed = results.filter((r) => r.pass).length
          const worst = results.reduce((m, r) => Math.max(m, r.diffPixels || 0), 0)
          summary.push({
            name: `waveshare-${lane}-HIL`,
            status: passed === results.length && results.length > 0 ? "PASS" : "FAIL",
            detail: `${passed}/${results.length} visual cases, worst ${worst}px`,
            report: `hil/${report}/index.html`,
          })
        }
      }
    }
  })

  // The text styles and the widest glyphs the 4.3B has, pixel for pixel
  // (hil/size-scale/text-styles.js). The glyphs wider than 32 px -
  // FreeUniversal 35's "%", "M", "W" - were cut off by the designer and the
  // firmware alike until 2026-09-30, and the project the board carries
  // shows none of them, so the check above could not see it. Runs after it
  // because it installs its own project; the next run's --rebake takes that
  // one as the installed project, which is as good as any.
  for (const [lane, device, label] of RGB_BOARDS) step(lane, async () => {
    console.log(`
  === Waveshare ${label} text styles and wide glyphs (device: ${device}) ===`)
    const report = lane === "ws4" ? "waveshare4/report" : "waveshare4v3b/report"
    {
      const reachable = (await httpGetStatus(`http://${device}/snapshot.bmp`)) === 200
      if (!reachable) {
        console.warn(`SKIPPED - device not reachable at http://${device}/snapshot.bmp`)
        summary.push({ name: `waveshare-${lane}-text-styles`, status: "SKIPPED", detail: `device unreachable at ${device}` })
      } else {
        const built = await run("node", ["hil/size-scale/text-styles.js", lane, "--upload", "--device", device], { cwd: REPO_ROOT })
        let detail = `could not build or install the screen (exit code ${built})`
        let ok = false
        if (built === 0) {
          clearResults(path.join(__dirname, report))
          const zip = path.join(__dirname, "size-scale", "out", `text-styles-${lane}.zip`)
          await run("node", ["hil/waveshare4v3b/orchestrator.js", "--device", device, "--project", zip, "--report", path.join(__dirname, report)], { cwd: REPO_ROOT })
          const results = readResults(path.join(__dirname, report))
          if (results) {
            const passed = results.filter((r) => r.pass).length
            ok = passed === results.length && results.length > 0
            detail = `${passed}/${results.length} screens, worst ${results.reduce((m, r) => Math.max(m, r.diffPixels || 0), 0)}px`
          } else {
            detail = "the comparison crashed - see output above"
          }
        }
        summary.push({ name: `waveshare-${lane}-text-styles`, status: ok ? "PASS" : "FAIL", detail })

        // The same project with the font cache's reserve beyond the PSRAM
        // (hil/font-budget.js): every screen change lets go of the fonts it
        // does not name, and every screen is still exact.
        if (built === 0) {
          const budgetReport = path.join(__dirname, lane === "ws4" ? "waveshare4/report-font-budget" : "waveshare4v3b/report-font-budget")
          const exit = await run("node", ["hil/font-budget.js", "--device", device, "--project", path.join(__dirname, "size-scale", "out", `text-styles-${lane}.zip`), "--report", budgetReport], { cwd: REPO_ROOT })
          summary.push({
            name: `waveshare-${lane}-font-budget`,
            status: exit === 2 ? "SKIPPED" : exit === 0 ? "PASS" : "FAIL",
            detail: exit === 2 ? "no font report in /api/debug" : exit === 0 ? "fonts let go on every screen change, every screen exact" : `exit code ${exit} - see output above`,
            report: `hil/${lane === "ws4" ? "waveshare4" : "waveshare4v3b"}/report-font-budget/index.html`,
          })
        }

        // A screen of text the board draws, in the 1-bit fonts and in the
        // 4-bit ones replacing them: at most 20 % slower to redraw
        // (hil/redraw-time.js, docs/2026-11-01-4bit-fonts.md T11). The 4.3B
        // only, the board the limit was set on.
        if (lane === "4v3b") {
          const exit = await run("node", ["hil/redraw-time.js", "--device", device], { cwd: REPO_ROOT })
          summary.push({
            name: "waveshare-4v3b-redraw-time",
            status: exit === 2 ? "SKIPPED" : exit === 0 ? "PASS" : "FAIL",
            detail: exit === 2 ? `device unreachable at ${device}` : exit === 0 ? "4-bit text at most 20 % slower to redraw than 1-bit" : `exit code ${exit} - see output above`,
          })
        }
      }
    }
  })

  // The text styles on the Knob too: its 4-bit fonts in every typography,
  // drawn by the board where a value is in the text (2026-11-02,
  // docs/2026-11-01-4bit-fonts.md T9). Its own orchestrator, the screens only.
  step("knob", async () => {
    console.log(`
  === Waveshare Knob text styles (device: ${WAVESHARE_DEVICE}) ===`)
    if ((await httpGetStatus(`http://${WAVESHARE_DEVICE}/snapshot.bmp`)) !== 200) {
      console.warn(`SKIPPED - device not reachable at http://${WAVESHARE_DEVICE}/snapshot.bmp`)
      summary.push({ name: "knob-text-styles", status: "SKIPPED", detail: `device unreachable at ${WAVESHARE_DEVICE}` })
      return
    }
    const built = await run("node", ["hil/size-scale/text-styles.js", "knob", "--upload", "--device", WAVESHARE_DEVICE], { cwd: REPO_ROOT })
    let detail = `could not build or install the screens (exit code ${built})`
    let ok = false
    if (built === 0) {
      clearResults(path.join(__dirname, "waveshare/report"))
      await run("node", ["hil/waveshare/orchestrator.js", "--device", WAVESHARE_DEVICE, "--project", path.join(__dirname, "size-scale", "out", "text-styles-knob.zip"), "--screens-only"], { cwd: REPO_ROOT })
      const results = readResults(path.join(__dirname, "waveshare/report"))
      if (results) {
        const passed = results.filter((r) => r.pass).length
        ok = passed === results.length && results.length > 0
        detail = `${passed}/${results.length} screens, worst ${results.reduce((m, r) => Math.max(m, r.diffPixels || 0), 0)}px`
      } else {
        detail = "the comparison crashed - see output above"
      }
    }
    summary.push({ name: "knob-text-styles", status: ok ? "PASS" : "FAIL", detail, report: "hil/waveshare/report/index.html" })
  })

  // There is no Android DDF freshness check any more, and there is nothing
  // left for one to compare. `public/ddf/android-phone.ddf.zip` was a
  // checked-in description of "an Android phone" - one screen size for a
  // class of devices - and it went on 2026-09-21 when the app started
  // building and announcing its own from the screen it actually has. What it
  // declares is asserted by DdfBuilderTest, in the app's own repo, which the
  // android-unit block below runs.

  // Same guard for the Waveshare 4.3B, and for the same reason: public/ddf
  // carries a copy of bytes whose editable source lives in another repo, so
  // something has to compare them or they drift silently. That is the exact
  // failure this DDF machinery was built to prevent - a device serving one
  // DDF while the designer holds another, both with correct hashes for what
  // they have, and no way to tell from either side.
  //
  // Checks the generator's own header and DeviceInfo hash too, so a firmware
  // source edited without regenerating is caught here as well.
  step("host", async () => {
    console.log("\n=== waveshare 4.3B DDF freshness ===")
    const ddfGenerator = path.join(FIRMWARE_REPO, "tools", "generate-ddf-header.js")
    const wsDdfZip = path.join(REPO_ROOT, "public", "ddf", "waveshare-touch-lcd-4v3b.ddf.zip")
    if (!fs.existsSync(ddfGenerator)) {
      console.warn(`SKIPPED - Firmware repo not checked out at ${FIRMWARE_REPO} (set SCHALTLI_FIRMWARE_REPO to override)`)
      summary.push({ name: "waveshare-ddf", status: "SKIPPED", detail: "Firmware repo not checked out", report: "" })
    } else {
      const exitCode = await run("node", [ddfGenerator, "ddf-source-waveshare4v3b", "--check", "--zip", wsDdfZip], {
        cwd: FIRMWARE_REPO,
      })
      summary.push({
        name: "waveshare-ddf",
        status: exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 0
            ? "public/ddf zip matches ddf-source-waveshare4v3b"
            : "stale - see the regenerate command printed above",
        report: "",
      })
    }

    // The 4" (tasks/waveshare-4-plan.md), curated from its first day like the
    // 4.3B whose firmware it runs.
    console.log("\n=== waveshare 4\" DDF freshness ===")
    const ws4DdfZip = path.join(REPO_ROOT, "public", "ddf", "waveshare-touch-lcd-4.ddf.zip")
    if (!fs.existsSync(ddfGenerator)) {
      summary.push({ name: "waveshare4-ddf", status: "SKIPPED", detail: "Firmware repo not checked out", report: "" })
    } else {
      const exitCode = await run("node", [ddfGenerator, "ddf-source-waveshare4", "--check", "--zip", ws4DdfZip], {
        cwd: FIRMWARE_REPO,
      })
      summary.push({
        name: "waveshare4-ddf",
        status: exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 0
            ? "public/ddf zip matches ddf-source-waveshare4"
            : "stale - see the regenerate command printed above",
        report: "",
      })
    }

    // The 7" (tasks/waveshare-7-plan.md): the 4.3B's firmware on a larger
    // glass, curated like the 4". No board on the bench, so this check is
    // all test:all has of it.
    console.log("\n=== waveshare 7\" DDF freshness ===")
    const ws7DdfZip = path.join(REPO_ROOT, "public", "ddf", "waveshare-touch-lcd-7.ddf.zip")
    if (!fs.existsSync(ddfGenerator)) {
      summary.push({ name: "waveshare7-ddf", status: "SKIPPED", detail: "Firmware repo not checked out", report: "" })
    } else {
      const exitCode = await run("node", [ddfGenerator, "ddf-source-waveshare7", "--check", "--zip", ws7DdfZip], {
        cwd: FIRMWARE_REPO,
      })
      summary.push({
        name: "waveshare7-ddf",
        status: exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 0
            ? "public/ddf zip matches ddf-source-waveshare7"
            : "stale - see the regenerate command printed above",
        report: "",
      })
    }

    // The T-Encoder Pro (tasks/lilygo-t-encoder-pro-plan.md), curated like
    // the 7".
    console.log("\n=== T-Encoder Pro DDF freshness ===")
    const tencDdfZip = path.join(REPO_ROOT, "public", "ddf", "lilygo-t-encoder-pro.ddf.zip")
    if (!fs.existsSync(ddfGenerator)) {
      summary.push({ name: "tencoder-ddf", status: "SKIPPED", detail: "Firmware repo not checked out", report: "" })
    } else {
      const exitCode = await run("node", [ddfGenerator, "ddf-source-lilygotencoderpro", "--check", "--zip", tencDdfZip], {
        cwd: FIRMWARE_REPO,
      })
      summary.push({
        name: "tencoder-ddf",
        status: exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 0
            ? "public/ddf zip matches ddf-source-lilygotencoderpro"
            : "stale - see the regenerate command printed above",
        report: "",
      })
    }

    // The knob, curated here since 2026-09-12. It announces itself over MQTT,
    // so the designer could always discover it - but only while it is powered
    // on and on the same broker, which makes "does this instance know the
    // knob?" depend on the weather. Its sibling in the same firmware repo, the
    // 4.3B, has been curated all along.
    console.log("\n=== waveshare knob DDF freshness ===")
    const knobDdfZip = path.join(REPO_ROOT, "public", "ddf", "waveshare-knob-1v8.ddf.zip")
    if (!fs.existsSync(ddfGenerator)) {
      console.warn(`SKIPPED - Firmware repo not checked out at ${FIRMWARE_REPO} (set SCHALTLI_FIRMWARE_REPO to override)`)
      summary.push({ name: "knob-ddf", status: "SKIPPED", detail: "Firmware repo not checked out", report: "" })
    } else {
      const exitCode = await run("node", [ddfGenerator, "ddf-source", "--check", "--zip", knobDdfZip], {
        cwd: FIRMWARE_REPO,
      })
      summary.push({
        name: "knob-ddf",
        status: exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 0
            ? "public/ddf zip matches ddf-source"
            : "stale - see the regenerate command printed above",
        report: "",
      })
    }

    // The PaperS3, curated from the day its DDF existed - before any of its
    // firmware did. That order is deliberate: the designer can lay out screens
    // for a device that cannot yet draw them, and the DDF is the thing both
    // sides have to agree on first.
    console.log("\n=== PaperS3 DDF freshness ===")
    const papers3DdfZip = path.join(REPO_ROOT, "public", "ddf", "m5stack-papers3.ddf.zip")
    if (!fs.existsSync(ddfGenerator)) {
      console.warn(`SKIPPED - Firmware repo not checked out at ${FIRMWARE_REPO} (set SCHALTLI_FIRMWARE_REPO to override)`)
      summary.push({ name: "papers3-ddf", status: "SKIPPED", detail: "Firmware repo not checked out", report: "" })
    } else {
      const exitCode = await run("node", [ddfGenerator, "ddf-source-papers3", "--check", "--zip", papers3DdfZip], {
        cwd: FIRMWARE_REPO,
      })
      summary.push({
        name: "papers3-ddf",
        status: exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 0
            ? "public/ddf zip matches ddf-source-papers3"
            : "stale - see the regenerate command printed above",
        report: "",
      })
    }
  }, { quick: true })

  // The PaperS3's e-ink refresh rule.
  //
  // The permanent form of the manual check that found the first rule
  // backwards on 2026-09-14: it flashed on the first tap after every pause
  // and never cleaned a quiet panel. Invisible to conformance, whose snapshot
  // is the canvas and not the glass. Switches to screen 0 and repaints, but
  // leaves the installed project alone.
  step("papers3", async () => {
    console.log(`\n=== PaperS3 refresh rule (device: ${PAPERS3_DEVICE}) ===`)
    {
      const exitCode = await run("node", ["hil/papers3/refresh-rule.js", "--device", PAPERS3_DEVICE], { cwd: REPO_ROOT })
      if (exitCode === 2) {
        summary.push({ name: "papers3-refresh", status: "SKIPPED", detail: `device unreachable at ${PAPERS3_DEVICE}` })
      } else {
        summary.push({
          name: "papers3-refresh",
          status: exitCode === 0 ? "PASS" : "FAIL",
          detail: exitCode === 0 ? "no ceiling, cleaned 10s after the last touch, not before" : `exit code ${exitCode} - see output above`,
        })
      }
    }
  })

  // The PaperS3's setup hold countdown (2026-09-15). Ten seconds with nothing
  // on the glass read as a gesture that did not work; the box now shows from
  // three seconds, over the project, and the panel cleans up after it. Holds
  // through /api/touch and puts the screen back.
  step("papers3", async () => {
    console.log(`\n=== PaperS3 setup hold countdown (device: ${PAPERS3_DEVICE}) ===`)
    {
      const exitCode = await run("node", ["hil/papers3/hold-countdown.js", "--device", PAPERS3_DEVICE], { cwd: REPO_ROOT })
      summary.push({
        name: "papers3-hold-countdown",
        status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 2
            ? `device unreachable at ${PAPERS3_DEVICE}`
            : exitCode === 0
              ? "box from 3 s, partial, gone on release, panel cleaned after"
              : `exit code ${exitCode} - see output above`,
      })
    }
  })

  // Two cross-device building blocks, checked on every board that shares
  // TestInterfaceServer and was ported after the knob (2026-09-14): a
  // snapshot client that stops reading must not take the board offline - one
  // had held a 4.3B's loop for 278s - and the radio's power save must be off,
  // which both ports had forgotten. The knob is left out of the second: it
  // has had power save off since 2026-08-24 but does not report it.
  const readerBoards = [
    { name: "4v3b", device: WAVESHARE_4V3B_DEVICE },
    { name: "ws4", device: WAVESHARE_4_DEVICE },
    { name: "papers3", device: PAPERS3_DEVICE },
    { name: "knob", device: WAVESHARE_DEVICE },
    { name: "tenc", device: TENCODER_DEVICE },
  ]
  for (const board of readerBoards) step(board.name, async () => {
    console.log(`\n=== stalled snapshot reader (${board.name}, device: ${board.device}) ===`)
    const exitCode = await run("node", ["hil/stalled-snapshot.js", "--device", board.device], { cwd: REPO_ROOT })
    summary.push({
      name: `${board.name}-stalled-reader`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${board.device}`
          : exitCode === 0
            ? "answers other requests while a snapshot reader stalls"
            : `exit code ${exitCode} - see output above`,
    })
  })
  // The knob's internal RAM under test-interface traffic: no leak, and the
  // low-water mark since boot - after the suites before this one, on their
  // project - above 32 KB. It lost its network at 684 bytes (2026-10-14).
  step("knob", async () => {
    console.log(`
=== internal heap (knob, device: ${WAVESHARE_DEVICE}) ===`)
    const exitCode = await run("node", ["hil/internal-heap.js", "--device", WAVESHARE_DEVICE], { cwd: REPO_ROOT })
    summary.push({
      name: "knob-internal-heap",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${WAVESHARE_DEVICE}`
          : exitCode === 0
            ? "no leak under snapshots and debug requests, room left for WiFi"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })
  // The 4.3B's: the same, and room under a large project of its own. In the
  // van an fopen found no internal RAM left under one and aborted the board
  // (2026-10-30). Installs that project, which is why it runs last in the lane,
  // and puts a small one back after, over USB if the board lost its network.
  step("4v3b", async () => {
    console.log(`
=== internal heap (4v3b, device: ${WAVESHARE_4V3B_DEVICE}) ===`)
    const exitCode = await run("node", ["hil/internal-heap.js", "--device", WAVESHARE_4V3B_DEVICE, "--own-device-id", "waveshare-touch-lcd-4v3b", "--usb-port", WAVESHARE_4V3B_PORT], { cwd: REPO_ROOT })
    summary.push({
      name: "4v3b-internal-heap",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${WAVESHARE_4V3B_DEVICE}`
          : exitCode === 0
            ? "no leak under snapshots and debug requests, room left under a large project of its own"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })
  // A boot whose WiFi comes up late must still start serving. Both ports
  // returned from setup when the first ten seconds passed without a link,
  // leaving a board that answered ping and refused port 80 until its next
  // restart - how a 4.3B conformance run ended on 2026-09-14. Restarts the
  // board, which is why it runs after the checks that want it undisturbed.
  for (const board of readerBoards.filter((b) => !ROUND_FIRMWARE.has(b.name))) step(board.name, async () => {
    console.log(`\n=== late WiFi at boot (${board.name}, device: ${board.device}) ===`)
    const exitCode = await run("node", ["hil/late-wifi.js", "--device", board.device], { cwd: REPO_ROOT })
    summary.push({
      name: `${board.name}-late-wifi`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${board.device}`
          : exitCode === 0
            ? "serves again after a boot with WiFi held back 20s"
            : `exit code ${exitCode} - see output above`,
    })
  })
  // A firmware upload over WiFi must land. One to the PaperS3 on 2026-09-15
  // got no answer and came back on the old firmware, and nothing on the
  // board could say why by the time anyone looked. Re-uploads the image each
  // board already runs, twice, and fails on a missing answer, the old slot or
  // a restart that was not by software. Restarts the board, like the one
  // above. Each board is also sent the other's build first, which it must
  // refuse (docs/2026-09-15-firmware-ota.md, decision 5).
  const firmwareEnvs = { "4v3b": "waveshare-touch-lcd-4v3b", ws4: "waveshare-touch-lcd-4", papers3: "m5stack-papers3", knob: "waveshare-knob-touch-lcd-1v8", tenc: "lilygo-t-encoder-pro" }
  const foreignEnvs = { "4v3b": "m5stack-papers3", ws4: "waveshare-touch-lcd-4v3b", papers3: "waveshare-touch-lcd-4v3b", knob: "waveshare-touch-lcd-4v3b", tenc: "waveshare-knob-touch-lcd-1v8" }
  for (const board of readerBoards.filter((b) => firmwareEnvs[b.name])) step(board.name, async () => {
    console.log(`\n=== firmware upload lands (${board.name}, device: ${board.device}) ===`)
    const exitCode = await run(
      "node",
      ["hil/firmware-upload.js", "--device", board.device, "--env", firmwareEnvs[board.name], "--foreign-env", foreignEnvs[board.name], "--install-checkout"],
      { cwd: REPO_ROOT },
    )
    summary.push({
      name: `${board.name}-firmware-upload`,
      status: exitCode === 2 || exitCode === 3 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${board.device}`
          : exitCode === 3
            ? "the firmware checkout's build is not what the board runs - see output above"
            : exitCode === 0
              ? "foreign build refused; two uploads answered, each booted from the other slot"
              : `exit code ${exitCode} - see output above`,
    })
  })
  // The same through MQTT, the way the designer updates firmware
  // (docs/2026-09-15-firmware-ota.md): up to date, another device, a bad
  // checksum and a foreign image all refused without a restart, then a forced
  // update of the running image through every status to the other slot, with
  // the retained trigger cleared behind it. Needs the broker.
  for (const board of readerBoards.filter((b) => firmwareEnvs[b.name])) step(board.name, async () => {
    console.log(`\n=== firmware update over MQTT (${board.name}, device: ${board.device}) ===`)
    const exitCode = await run(
      "node",
      ["hil/firmware-ota.js", "--device", board.device, "--env", firmwareEnvs[board.name], "--foreign-env", foreignEnvs[board.name]],
      { cwd: REPO_ROOT },
    )
    summary.push({
      name: `${board.name}-firmware-ota`,
      status: exitCode === 2 || exitCode === 3 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device or MQTT broker unreachable (${board.device})`
          : exitCode === 3
            ? "the firmware checkout's build is not what the board runs - see output above"
            : exitCode === 0
              ? "four refusals without a restart, then an update through every status to the other slot"
              : `exit code ${exitCode} - see output above`,
    })
  })
  // And through the designer's own Deploy dialog, in a real browser against
  // the real board: "From file..." with the running image, followed to
  // "Rebooting" in the dialog and to the other slot on the board. The one
  // check that the URL the designer hands out, the image it serves and the
  // status the board reports all meet. Needs the dev server and the broker.
  for (const board of readerBoards.filter((b) => firmwareEnvs[b.name])) step(board.name, () => exclusively("designer firmware", async () => {
    console.log(`\n=== firmware update through the designer (${board.name}, device: ${board.device}) ===`)
    const exitCode = await run(
      "node",
      ["hil/firmware-designer.js", "--device", board.device, "--env", firmwareEnvs[board.name], "--source", "file"],
      { cwd: REPO_ROOT },
    )
    summary.push({
      name: `${board.name}-firmware-designer`,
      status: exitCode === 2 || exitCode === 3 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device, designer or MQTT broker unreachable (${board.device})`
          : exitCode === 3
            ? "the firmware checkout's build is not what the board runs - see output above"
            : exitCode === 0
              ? "installed from the Deploy dialog, followed to Rebooting, running on the other slot"
              : `exit code ${exitCode} - see output above`,
    })
  }))
  for (const board of readerBoards.filter((b) => !ROUND_FIRMWARE.has(b.name))) step(board.name, async () => {
    console.log(`\n=== radio power save (${board.name}, device: ${board.device}) ===`)
    const exitCode = await run("node", ["hil/radio-awake.js", "--device", board.device], { cwd: REPO_ROOT })
    summary.push({
      name: `${board.name}-radio-awake`,
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? `device unreachable at ${board.device}`
          : exitCode === 0
            ? "radio power save off"
            : `exit code ${exitCode} - see output above`,
    })
  })

  // The Android app's own JVM unit tests: the arc rasterizer held to the
  // numbers the designer's copy produces (hil/android/fixtures/
  // build-arc-golden.js records them), and what the app's runtime-built DDF
  // declares about the phone it is on. Neither needs a phone or a broker,
  // and both belong in this suite rather than in that repo alone: the golden
  // file is generated from THIS repo, so a change to lib/arc-raster.ts here
  // is exactly what invalidates it, and the person making that change is the
  // one who has to see it go red.
  // The brand mark exists twice now: brand/glyphs.js here, and BrandGlyphs.kt
  // in the app, which is generated from it. Same argument as the DDF
  // freshness checks above - a copy nobody compares is a copy that drifts, and
  // this one is 5 KB of curve numbers that no human will ever diff.
  step("host", async () => {
    console.log("\n=== brand glyphs freshness (Android copy) ===")
    {
      const exitCode = await run("node", ["scripts/gen-brand-glyphs.js", ANDROID_REPO, "--check"], { cwd: REPO_ROOT })
      summary.push({
        name: "brand-glyphs",
        status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 2
            ? "Android repo not checked out"
            : exitCode === 0
              ? "the app's outlines match brand/glyphs.js"
              : "stale - see the regenerate command printed above",
        report: "",
      })
    }
  }, { quick: true })

  step("android", async () => {
    console.log("\n=== android unit tests (arc rasterizer, DDF) ===")
    if (!fs.existsSync(path.join(ANDROID_REPO, "app", "build.gradle.kts"))) {
      console.warn(`SKIPPED - Android repo not checked out at ${ANDROID_REPO} (set SCHALTLI_ANDROID_REPO to override)`)
      summary.push({ name: "android-unit", status: "SKIPPED", detail: "Android repo not checked out", report: "" })
    } else {
      const gradle = findGradle()
      if (!gradle) {
        console.warn("SKIPPED - no Gradle found (no wrapper in the Android repo, none on PATH, none unpacked under ~/.gradle)")
        summary.push({ name: "android-unit", status: "SKIPPED", detail: "no Gradle available", report: "" })
      } else {
        // JAVA_HOME is passed explicitly rather than relied on: Gradle finds a
        // JVM through it, and Android Studio's bundled one is never on PATH.
        const javaHome = findJavaHome()
        if (javaHome) console.log(`using JAVA_HOME=${javaHome}`)
        else console.warn("no JVM found - Gradle will fail rather than run; set JAVA_HOME to fix")
        const exitCode = await run(gradle, ["testDebugUnitTest", "--console=plain"], {
          cwd: ANDROID_REPO,
          env: javaHome ? { ...process.env, JAVA_HOME: javaHome } : process.env,
        })
        summary.push({
          name: "android-unit",
          status: exitCode === 0 ? "PASS" : "FAIL",
          detail: exitCode === 0 ? "arc rasterizer matches the designer; DDF declares its own screen" : `exit code ${exitCode} - see output above`,
          report: "",
        })
      }
    }
  }, { quick: true })

  // The device settings in the app (tasks/device-settings-todo.md A1): from
  // a fresh install's state to the broker set through its MQTT page, the
  // Display page, the test pattern. Before the HIL run below, which deploys
  // its fixture onto the phone this leaves with no project.
  step("android", async () => {
    console.log("\n=== android device settings ===")
    const exitCode = await run("node", ["hil/android/settings-main.js"], { cwd: REPO_ROOT })
    summary.push({
      name: "android-settings",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? "no phone with its test interface on (node hil/android/test-interface.js on)"
          : exitCode === 0
            ? "the main page with no project, MQTT red then set through its page, Display saved at the tap, the test pattern's finger and long press"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The app's clock (tasks/clock-todo.md C3), as each board's clock-sync:
  // pinned and unpinned, set from schaltli/clock, asking on
  // schaltli/clock/get. Shares the one broker with the boards' clock steps.
  step("android", () => exclusively("clock-broker", async () => {
    console.log("\n=== android clock ===")
    const exitCode = await run("node", ["hil/clock-sync.js", "--android"], { cwd: REPO_ROOT })
    summary.push({
      name: "android-clock-sync",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? "no phone with its test interface on, or an app without the clock"
          : exitCode === 0
            ? "pinned time and no time, set from schaltli/clock, a payload without offset dropped, asks on schaltli/clock/get"
            : `exit code ${exitCode} - see output above`,
    })
  }), { quick: true })

  // Opened from a project (A2): the button through the PIN and its lock, the
  // hold only with no button, the old id, a project without a PIN.
  step("android", async () => {
    console.log("\n=== android device name and commands ===")
    const exitCode = await run("node", ["hil/android/device-name.js"], { cwd: REPO_ROOT })
    summary.push({
      name: "android-device-name",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? "no phone with its test interface on (node hil/android/test-interface.js on)"
          : exitCode === 0
            ? "hello name/model/project, name/set and its refusals, «Device name» and its page, display/dim/all, a rename, restart with a retained command left"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The night screen (docs/2026-12-06-night-screen.md, #91).
  step("android", async () => {
    console.log("\n=== android night screen ===")
    const exitCode = await run("node", ["hil/android/night-screen.js"], { cwd: REPO_ROOT })
    summary.push({
      name: "android-night-screen",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? "no phone with its test interface on (node hil/android/test-interface.js on)"
          : exitCode === 0
            ? "«Then» a screen at «Idle brightness», idle state and command, the tap only wakes, «Last screen» and «On wake», a missing night screen"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  step("android", async () => {
    console.log("\n=== android device settings from a project ===")
    const exitCode = await run("node", ["hil/android/settings-open.js"], { cwd: REPO_ROOT })
    summary.push({
      name: "android-settings-open",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? "no phone online on the broker"
          : exitCode === 0
            ? "the button asks the PIN, three wrong lock it a minute, the hold only with no button, the old id, no PIN with a project without one"
            : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  step("android", async () => {
    console.log("\n=== android HIL ===")
    if (!fs.existsSync(ANDROID_PROJECT)) {
      console.warn(`SKIPPED - no committed Android HIL fixture yet (expected at ${path.relative(REPO_ROOT, ANDROID_PROJECT)})`)
      summary.push({ name: "android-HIL", status: "SKIPPED", detail: "no fixture committed yet", report: "hil/android/report/index.html" })
    } else {
      // The phone is found by its test interface on the broker since
      // 2026-10-14 (hil/android/phone.js, #70), not on the cable.
      const phones = [...(await require("./device-mqtt").testInterfaces(undefined, 2000).catch(() => new Map()))]
        .filter(([id]) => id.startsWith("android-"))
      const serial = await adbConnectedDevice()
      if (phones.length === 0) {
        console.warn("SKIPPED - no phone with its test interface on (node hil/android/test-interface.js on)")
        summary.push({ name: "android-HIL", status: "SKIPPED", detail: "no phone with its test interface on", report: "hil/android/report/index.html" })
      } else {
        clearResults(path.join(__dirname, "android/report"))
        const exitCode = await run("node", ["hil/android/orchestrator.js", "--project", ANDROID_PROJECT, ...(serial ? ["--device", serial] : [])], { cwd: REPO_ROOT })
        const results = readResults(path.join(__dirname, "android/report"))
        if (!results && exitCode === 2) {
          // On the cable but not on this broker - the phone on another wifi
          // (hil/android/orchestrator.js, phoneOnline).
          summary.push({ name: "android-HIL", status: "SKIPPED", detail: "phone not connected to the MQTT broker", report: "hil/android/report/index.html" })
        } else if (!results) {
          summary.push({ name: "android-HIL", status: "FAIL", detail: `crashed (exit code ${exitCode}) - see output above`, report: "hil/android/report/index.html" })
        } else {
          const tested = results.filter((r) => !r.skipped)
          const passed = tested.filter((r) => r.pass).length
          // The exit code as well: a run that failed after its report was
          // written - the swipe or the install check, which never reach
          // results.json - is not a green one (issue #13).
          const ok = passed === tested.length && tested.length > 0 && exitCode === 0
          summary.push({
            name: "android-HIL",
            status: ok ? "PASS" : "FAIL",
            detail:
              `${passed}/${tested.length} cases (${results.length - tested.length} screen(s) skipped)` +
              (exitCode !== 0 ? `, but the run exited ${exitCode} - see output above` : ""),
            report: "hil/android/report/index.html",
          })
        }
      }
    }
  }, { quick: true })

  // A Clock in the app (tasks/clock-todo.md C8, hil/android/clock.js): the
  // app's time pinned, the hands and the date where the designer draws them;
  // with no time none of them.
  step("android", async () => {
    console.log("\n=== android clock (drawn) ===")
    const exitCode = await run("node", ["hil/android/clock.js"], { cwd: REPO_ROOT })
    summary.push({
      name: "android-clock",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail: exitCode === 2 ? "no phone with its test interface on, or the app does not declare clock" : exitCode === 0 ? "Modern at a pinned time, hands and date; without a time none" : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The phone's own battery (docs/2026-12-29-device-battery.md, contract
  // 2.18): what hil/device-battery.js checks on a board, and the system's
  // own number.
  step("android", async () => {
    console.log("\n=== android display battery ===")
    const exitCode = await run("node", ["hil/android/battery.js"], { cwd: REPO_ROOT })
    summary.push({
      name: "android-display-battery",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail: exitCode === 2 ? "no phone with its test interface on" : exitCode === 0 ? "the prebuilt shows made-up values as in the designer, nothing with no battery, the system's own number after" : `exit code ${exitCode} - see output above`,
    })
  }, { quick: true })

  // The Camera in the app, against the fake camera (hil/android/camera.js):
  // rate, delay and every way a camera can fail, as on the boards.
  step("android", async () => {
    console.log("\n=== android camera ===")
    const exitCode = await run("node", ["hil/android/camera.js"], { cwd: REPO_ROOT })
    summary.push({
      name: "android-camera",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail: exitCode === 2 ? "no phone with its test interface on, no ffmpeg, or the app does not declare camera" : exitCode === 0 ? "rate, delay and every failure mode of the fake camera" : `exit code ${exitCode} - see output above`,
    })
  })

  // What the app refuses and how it goes dark (schaltli-android#3, #5):
  // a board's export sent to the phone, an Android bundle for another phone,
  // and the backlight after the display timeout (hil/android/app-guards.js).
  step("android", async () => {
    console.log("\n=== android app guards ===")
    {
      const serial = await adbConnectedDevice()
      const exitCode = serial ? await run("node", ["hil/android/app-guards.js", "--device", serial], { cwd: REPO_ROOT }) : 2
      summary.push({
        name: "android-guards",
        status: exitCode === 0 ? "PASS" : exitCode === 2 ? "SKIPPED" : "FAIL",
        detail:
          exitCode === 0
            ? "a board's export refused, another phone's bundle installed, dark with the backlight off, a touch wakes"
            : exitCode === 2
              ? "no phone on the cable or on the broker"
              : `exit code ${exitCode} - see output above`,
        report: "",
      })
    }
  })

  // A first setup with no phone and no access point (tasks/device-settings-
  // todo.md checkpoint 3, #81): the 4.3B erased whole, then WiFi and broker
  // through its settings alone, then a deploy over MQTT. Erases the board,
  // so armed only by SCHALTLI_FIRST_SETUP=1 (the broker to type in:
  // SCHALTLI_FIRST_SETUP_BROKER=<host:port>).
  step("4v3b", async () => {
    console.log(`
=== 4v3b first setup from an erased chip (device: ${WAVESHARE_4V3B_DEVICE}, port: ${WAVESHARE_4V3B_PORT}) ===`)
    if (process.env.SCHALTLI_FIRST_SETUP !== "1" || !process.env.SCHALTLI_FIRST_SETUP_BROKER) {
      console.warn("SKIPPED - destructive: set SCHALTLI_FIRST_SETUP=1 and SCHALTLI_FIRST_SETUP_BROKER=<host:port> to run it")
      summary.push({ name: "4v3b-first-setup", status: "SKIPPED", detail: "not armed (erases the 4.3B)" })
      return
    }
    const exitCode = await run("node", ["hil/waveshare4v3b/first-setup.js", "--device", WAVESHARE_4V3B_DEVICE, "--port", WAVESHARE_4V3B_PORT, "--broker", process.env.SCHALTLI_FIRST_SETUP_BROKER], {
      cwd: REPO_ROOT,
      env: { ...process.env, SCHALTLI_FACTORY_FLASH: "1" },
    })
    summary.push({
      name: "4v3b-first-setup",
      status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
      detail:
        exitCode === 2
          ? "skipped - see output above"
          : exitCode === 0
            ? "erased chip to WiFi, broker and project, no phone, no access point"
            : `exit code ${exitCode} - see output above`,
    })
  })

  // The same first setup on the round boards (tasks/device-settings-todo.md
  // K2), by the ring alone: the knob confirms with a tap beside the items,
  // the T-Encoder Pro with its key. Armed as the 4.3B's.
  // The PaperS3 too (P2), by taps.
  for (const [lane, device, port, deviceId, ring] of [
    ["knob", WAVESHARE_DEVICE, WAVESHARE_PORT, "waveshare-knob-1v8", "tap"],
    ["tenc", TENCODER_DEVICE, TENCODER_PORT, "lilygo-t-encoder-pro", "key"],
    ["papers3", PAPERS3_DEVICE, PAPERS3_PORT, "m5stack-papers3", null],
  ]) {
    step(lane, async () => {
      console.log(`
=== ${lane} first setup from an erased chip${ring ? ", by the ring" : ""} (device: ${device}, port: ${port}) ===`)
      if (process.env.SCHALTLI_FIRST_SETUP !== "1" || !process.env.SCHALTLI_FIRST_SETUP_BROKER) {
        console.warn(`SKIPPED - destructive: set SCHALTLI_FIRST_SETUP=1 and SCHALTLI_FIRST_SETUP_BROKER=<host:port> to run it`)
        summary.push({ name: `${lane}-first-setup`, status: "SKIPPED", detail: `not armed (erases the ${lane})` })
        return
      }
      const exitCode = await run(
        "node",
        ["hil/waveshare4v3b/first-setup.js", "--device", device, "--port", port, "--device-id", deviceId, ...(ring ? ["--ring", ring] : []), "--broker", process.env.SCHALTLI_FIRST_SETUP_BROKER],
        { cwd: REPO_ROOT, env: { ...process.env, SCHALTLI_FACTORY_FLASH: "1" } },
      )
      summary.push({
        name: `${lane}-first-setup`,
        status: exitCode === 2 ? "SKIPPED" : exitCode === 0 ? "PASS" : "FAIL",
        detail:
          exitCode === 2
            ? "skipped - see output above"
            : exitCode === 0
              ? `erased chip to WiFi, broker and project${ring ? " by the ring alone" : ""}, no access point`
              : `exit code ${exitCode} - see output above`,
      })
    })
  }

  // Flashing a blank chip over USB: the one proof a factory image really
  // boots (docs/2026-09-18-factory-image.md, decision 9). It erases the board
  // it touches, credentials and all, so it does nothing unless it is armed AND
  // told which port - a nightly run must never wipe the van's panel. Listed
  // here anyway, so it stays visible rather than becoming a script nobody
  // remembers.
  step("host", async () => {
    console.log("\n=== factory flash (USB) ===")
    {
      const args = ["hil/factory-flash/run.js"]
      if (process.env.SCHALTLI_FACTORY_FLASH_DEVICE) args.push("--device", process.env.SCHALTLI_FACTORY_FLASH_DEVICE)
      if (process.env.SCHALTLI_FACTORY_FLASH_PORT) args.push("--port", process.env.SCHALTLI_FACTORY_FLASH_PORT)
      const armed = process.env.SCHALTLI_FACTORY_FLASH === "1" && process.env.SCHALTLI_FACTORY_FLASH_PORT
      if (!armed) {
        console.warn("SKIPPED - destructive: set SCHALTLI_FACTORY_FLASH=1, SCHALTLI_FACTORY_FLASH_DEVICE=<id>" +
          " and SCHALTLI_FACTORY_FLASH_PORT=<port> to run it")
        summary.push({
          name: "factory-flash",
          status: "SKIPPED",
          detail: "not armed (erases the board it flashes)",
          report: "",
        })
      } else {
        const exitCode = await run("node", args, { cwd: REPO_ROOT })
        const results = fs.existsSync(path.join(__dirname, "factory-flash/results.json"))
          ? JSON.parse(fs.readFileSync(path.join(__dirname, "factory-flash/results.json"), "utf8"))
          : null
        summary.push({
          name: "factory-flash",
          status: !results ? "FAIL" : results.status === "pass" ? "PASS" : results.status === "skipped" ? "SKIPPED" : "FAIL",
          detail: results ? results.detail : `crashed (exit code ${exitCode}) - see output above`,
          report: "hil/factory-flash/results.json",
        })
      }
    }
  })

  // The designer built for production and served on its own port, for the
  // e2e suite and for every HIL script that renders through it: `next dev`
  // answers one request at a time, and with four lanes asking at once its
  // test page timed out (2026-10-13). The firmware update through the
  // designer stays on the dev server (HIL_DESIGNER_BASE): the board fetches
  // the image from it.
  let stopProductionServer = () => {}
  try {
    stopProductionServer = await startProductionServer()
    process.env.DESIGNER_URL = `http://localhost:${PRODUCTION_PORT}`
    process.env.HIL_DESIGNER_URL = `http://localhost:${PRODUCTION_PORT}/test-render`
  } catch (err) {
    plainWarn(`production server not started (${err.message}) - the e2e suite fails, the HIL scripts use the dev server`)
  }

  // The 4.3B at its recommended pixel clock, whatever it is set to: at 16 MHz
  // the WiFi drops to a tenth and drawing slows, and its camera, redraw time,
  // clock, navigator and more failed on that alone (2026-12-12). Set back
  // after the last step.
  const ownClock = await pixelClockOf(WAVESHARE_4V3B_DEVICE)
  if (ownClock) {
    const ok = await setPixelClock(WAVESHARE_4V3B_DEVICE, 0)
    plainLog(`4.3B pixel clock ${ownClock} MHz -> the recommended one for this run${ok ? "" : " FAILED"}`)
  }

  // The lanes at once, each its steps in order; then what waits for all.
  fs.rmSync(LOG_DIR, { recursive: true, force: true })
  fs.mkdirSync(LOG_DIR, { recursive: true })
  plainLog(`\n${QUICK ? "test:quick" : "test:all"}: lanes ${[...lanes.keys()].join(", ")} at once; logs in ${path.relative(REPO_ROOT, LOG_DIR)}`)
  await Promise.all(
    [...lanes.entries()].map(([name, steps]) => {
      const lane = { name, logFile: path.join(LOG_DIR, `${name}.log`), pending: "", lastEntryAt: Date.now() }
      return laneContext.run(lane, async () => {
        for (const fn of steps) {
          try {
            await fn()
          } catch (err) {
            summary.push({ name: `${name}-step`, status: "FAIL", detail: `crashed: ${err.message}` })
          }
        }
        if (lane.pending) laneWrite(lane, "\n")
        plainLog(`[${name}] lane done after ${Math.round((Date.now() - startedAt) / 1000)} s`)
      })
    }),
  )
  lastEntryAt = Date.now()
  for (const fn of finale) await fn()
  if (ownClock && !(await setPixelClock(WAVESHARE_4V3B_DEVICE, ownClock))) {
    plainWarn(`could not set the 4.3B's pixel clock back to ${ownClock} MHz - set it on its Display page`)
  }
  stopProductionServer()

  console.log("\n=== Test Summary ===")
  const laneOrder = ["", ...lanes.keys(), "pair"]
  summary.sort((a, b) => laneOrder.indexOf(a.lane || "") - laneOrder.indexOf(b.lane || ""))
  for (const s of summary) {
    console.log(`${(s.lane || "-").padEnd(8)} ${s.name.padEnd(28)} ${s.status.padEnd(8)} ${String(s.seconds ?? "").padStart(5)} s  ${s.detail}`)
  }
  console.log(`
Total: ${Math.round((Date.now() - startedAt) / 60000)} min`)
  console.log("\nReports:")
  // Not every suite produces one - the MQTT deploy check has nothing to
  // show beyond its own output - so skip those rather than printing
  // "undefined" next to their name.
  for (const s of summary.filter((s) => s.report)) {
    console.log(`  ${s.name}: ${s.report}`)
  }

  const anyFail = summary.some((s) => s.status === "FAIL")
  console.log(`\nOverall: ${anyFail ? "FAIL" : "PASS"}`)
  process.exit(anyFail ? 1 : 0)
}

main()
