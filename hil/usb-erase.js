// A board's project erased over USB: its LittleFS, where the deployed
// project is all there is (settings and WiFi live in NVS). Shared by
// hil/internal-heap.js, which clears a large project a board cannot start
// on, and hil/waveshare4v3b/status-screen.js, which needs a board with no
// project (designer docs/2026-11-18-device-settings.md).

const fs = require("fs")
const path = require("path")

// LittleFS is the `spiffs` partition of default_16MB.csv, which every
// 16 MB board of this bench uses (schaltli-firmware platformio.ini): the
// deployed project is all it holds - settings and WiFi live in NVS.
const LITTLEFS_OFFSET = "0xc90000"
const LITTLEFS_SIZE = "0x360000"

// Through PlatformIO's Python and esptool, as hil/test-interface.js's reset.
function eraseProjectOverUsb(port) {
  const { execFileSync } = require("child_process")
  const os = require("os")
  const home = os.homedir()
  const python = [path.join(home, ".platformio", "penv", "Scripts", "python.exe"), path.join(home, ".platformio", "penv", "bin", "python")]
    .find((p) => fs.existsSync(p))
  const packages = path.join(home, ".platformio", "packages")
  const esptool = fs.readdirSync(packages)
    .filter((d) => d.startsWith("tool-esptoolpy"))
    .map((d) => path.join(packages, d, "esptool.py"))
    .find((p) => fs.existsSync(p))
  if (!python || !esptool) throw new Error("PlatformIO's Python or esptool was not found")
  // The board's USB drops while it restarts; a second try catches it settled.
  let last
  for (let i = 0; i < 3; i++) {
    try {
      execFileSync(python, [esptool, "--port", port, "erase_region", LITTLEFS_OFFSET, LITTLEFS_SIZE], { encoding: "utf8", stdio: "pipe", timeout: 120000 })
      return
    } catch (e) {
      // The erase done, only the reset after it failed: the 4" leaves the USB
      // as it restarts, and pySerial on Windows reports that as «Cannot
      // configure port» (2026-11-28). The board restarts all the same.
      const out = `${e.stdout ?? ""}${e.stderr ?? ""}`
      if (/Erase completed successfully/i.test(out) && /Hard resetting/i.test(out)) return
      last = e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000)
    }
  }
  throw new Error(`esptool erase_region failed on ${port}: ${last && last.message}`)
}

module.exports = { eraseProjectOverUsb, LITTLEFS_OFFSET, LITTLEFS_SIZE }
