// Proves the device settings' restart count on the RGB boards (#86): a
// crash is counted, survives the restart it causes, and leaves its address.
//
// Why (2026-11-29): a 4.3B in the field woke to the panel's colour self test
// until power went off and on, and nothing could say afterwards whether it
// had crashed - the reset reason /api/debug shows is gone after a power
// cycle and needs the test interface's password. The firmware now counts
// starts from power, crashes and brownouts in NVS and shows them on the main
// page with the last core dump's address (settings/RestartLog.h).
//
// GET /api/debug reports the main page's line, "Starts: <n> power-on, <n>
// crashes, <n> brownouts[ - last crash 0x…, elf …]"; ?set=crash=panic
// panics on purpose. This asserts:
//
//   1. the line is there
//   2. after a panic the board comes back, its last reset "panic"
//   3. one crash more, power-on and brownouts unchanged
//   4. a last crash's address, from a dump of the loop task (?set=coredump)
//
// Run: node -r ./hil/device-auth.js hil/waveshare4v3b/restart-counts.js --device <ip>
// Exit 0 pass, 1 fail, 2 device not reachable (skipped, loudly).

function parseArgs(argv) {
  const args = { device: process.env.HIL_WAVESHARE_4V3B_DEVICE || "192.168.1.117" }
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--device") args.device = argv[++i]
  }
  return args
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function debug(base, set) {
  const res = await fetch(`${base}/api/debug${set ? `?set=${set}` : ""}`, { signal: AbortSignal.timeout(8000) })
  return res.text()
}

function parse(text) {
  const m = text.match(/Starts: (\d+) power-on, (\d+) crash(?:es)?, (\d+) brownouts?(?: - last crash (0x[0-9a-f]{8}), elf (\w+))?/)
  if (!m) return null
  return { powerOn: +m[1], crashes: +m[2], brownouts: +m[3], pc: m[4] || null, elf: m[5] || null, line: m[0] }
}

async function main() {
  const { device } = parseArgs(process.argv)
  const base = `http://${device}`
  let failed = false
  const check = (ok, label) => {
    console.log(`  ${ok ? "PASS" : "FAIL"} ${label}`)
    if (!ok) failed = true
    return ok
  }

  let before
  try {
    before = parse(await debug(base))
  } catch (e) {
    console.log(`SKIPPED - ${device} not reachable: ${e.message}`)
    process.exit(2)
  }
  console.log(`restart counts on ${device}`)
  if (!check(!!before, `1. the line is there: «${before?.line}»`)) process.exit(1)

  await debug(base, "crash=panic")
  // Down within a second, back after the boot and WiFi.
  await sleep(4000)
  let text = null
  const t0 = Date.now()
  while (Date.now() - t0 < 60000) {
    try {
      text = await debug(base)
      break
    } catch {
      await sleep(2000)
    }
  }
  if (!check(!!text, "2. the board came back after the panic")) process.exit(1)
  check(/last reset panic/.test(text), `2. its last reset: «${(text.match(/last reset [^,\n]*/) || ["none"])[0]}»`)

  const after = parse(text)
  check(!!after && after.crashes === before.crashes + 1, `3. crashes ${before.crashes} -> ${after?.crashes}`)
  check(!!after && after.powerOn === before.powerOn && after.brownouts === before.brownouts,
    `3. power-on ${before.powerOn} -> ${after?.powerOn}, brownouts ${before.brownouts} -> ${after?.brownouts}`)
  // In the firmware's own code (0x42…), not the panic routine every abort()
  // passes through.
  check(/^0x4[23]/.test(after?.pc || ""), `4. the last crash's address, in the firmware's code: ${before.pc || "none"} -> ${after?.pc} (elf ${after?.elf})`)
  // The same abort() gives the same address every run, so whether the dump
  // is this panic's is asked of the dump itself: the loop task's, this
  // build's.
  const dump = JSON.parse(await debug(base, "coredump"))
  check(dump.task === "loopTask" && !!after?.elf && dump.elf.startsWith(after.elf), `4. the dump is this panic's: task «${dump.task}», elf ${dump.elf?.slice(0, 8)}`)

  console.log(failed ? `FAIL - the restart count on ${device}` : `PASS - ${device} counts a crash and names where it was`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
