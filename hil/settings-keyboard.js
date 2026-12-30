#!/usr/bin/env node
// The device settings' keyboard under a finger that does not hit a key's
// middle (the 4", 2026-12-12: taps 1 to 10 px off a key did nothing, and a
// WiFi password took several tries a letter). On the board's name page, over
// USB, with no network needed; «Cancel» at the end, so nothing is changed.
//
//   node hil/settings-keyboard.js --port COM10 [--still]
//
// 1. a finger landing just beside a key types it, before it lifts
// 2. lifting it types nothing more
// 3. the serial log names neither the key nor the place
// 4. a cursor blinks after the text and changes nothing else on the page
//    (not looked at with --still: e-paper, where it stands)
// 5. a finger on the line puts the cursor anywhere in the text, and keys act
//    there
//
// Exit code: 0 pass, 1 fail, 2 skipped (nothing on the port, settings not open).

const path = require("path")
const { forPort, sleep } = require("./device-settings-ui")
const { listen, tap, touch, release } = require("./usb-touch")
const { snap, writePng } = require("./usb-snap")

const at = process.argv.indexOf("--port")
const PORT = at >= 0 ? process.argv[at + 1] : "COM10"
const STILL = process.argv.includes("--still")
const OUT_DIR = path.join(__dirname, "settings-keyboard-report")
const { ui, until, tapItem, wake } = forPort(PORT, { ring: null })

let failed = 0
const result = (ok, what) => {
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"} ${what}`)
}
const line = (page) => page?.items.find((i) => i.kind === "text")?.label ?? ""
const key = (page, label) => page.items.find((i) => i.kind === "key" && i.label === label)

async function main() {
  await wake()
  let page = ui()
  const name = page?.items.find((i) => i.action === "edit-name")
  if (page?.page !== "main" || !name) {
    console.warn(`SKIPPED - the settings' main page is not open on ${PORT} (${page?.page ?? "no answer"})`)
    process.exit(2)
  }
  touch(PORT, [[name.x + name.w / 2, name.y + name.h / 2]])
  release(PORT)
  page = await until((p) => p.page === "name", 8000, 500)
  if (page?.page !== "name") throw new Error(`the name did not open its keyboard: ${page?.page}`)

  try {
    // Room in the line first: a name may be at its full length.
    for (let i = 0; i < 4 && line(page).length; i++) {
      await tapItem(page, "Del", 400)
      page = ui()
    }
    const q = key(page, "q")
    const a = key(page, "a")
    for (const [label, x, y] of [
      ["q", q.x - 4, q.y + q.h / 2],
      ["a", a.x + a.w / 2, a.y - 1],
      ["q", q.x + q.w / 2, q.y - 5],
    ]) {
      const before = line(ui())
      touch(PORT, [[x, y]])
      await sleep(400)
      const held = line(ui())
      result(held === before + label, `${Math.round(x)},${Math.round(y)} beside «${label}»: typed while the finger is down («${before}» -> «${held}»)`)
      release(PORT)
      await sleep(400)
      result(line(ui()) === held, "its lift types nothing more")
    }
    const log = await listen(PORT, 2000, `hil-tap ${Math.round(q.x + q.w / 2)} ${Math.round(q.y + q.h / 2)}`)
    const said = log.split(/\r?\n/).filter((l) => l && !l.startsWith("[hil]"))
    result(said.some((l) => l.includes("(a key)")) && !said.some((l) => /\[touch\] (down|up)|: q$/.test(l)), `the log says that a key was typed, not which: ${said.join(" | ")}`)

    // The cursor under a finger: a tap near the line's start, slid on from
    // there and off the line, typing and «Del» where it stands.
    {
      const typed = () => ui().items.find((i) => i.kind === "text" && i.marked)
      const field = typed()
      const text = field.label
      const y = field.y + field.h / 2
      const back = () => typed().back ?? 0
      touch(PORT, [[field.x + 3, y]])
      await sleep(300)
      // E-paper draws the cursor once the finger lifts.
      if (!STILL) result(back() === text.length, `a finger at the line's start: the cursor there (${back()} characters after it, of ${text.length})`)
      touch(PORT, [[field.x + 3 + 12 * 3 + 2, Math.max(5, y - 120)]])
      await sleep(300)
      if (!STILL) result(back() === text.length - 3, `slid 38 px on and off the line, still down: three characters further (${back()} after it)`)
      release(PORT)
      await sleep(STILL ? 800 : 300)
      result(back() === text.length - 3, `lifted: it stays there (${back()} after it)`)
      const q = key(ui(), "q")
      tap(PORT, q.x + q.w / 2, q.y + q.h / 2)
      await sleep(400)
      const want = text.slice(0, 3) + "q" + text.slice(3)
      result(typed().label === want, `«q» typed at the cursor: «${typed().label}»`)
      await tapItem(ui(), "Del", 400)
      result(typed().label === text && back() === text.length - 3, `«Del» takes it away again, the cursor stays: «${typed().label}»`)
      tap(PORT, field.x + field.w - 5, y)
      await sleep(STILL ? 800 : 300)
      result(back() === 0, "a tap at the right edge: back at the end")
    }

    // Pictures at any moment of the blink: two that differ, and only there.
    // Not on e-paper, where nothing blinks (PanelPainter.h).
    if (!STILL) {
      const page = ui()
      const field = page.items.find((i) => i.kind === "text" && i.marked)
      const title = page.items.find((i) => i.kind === "title")
      // A picture takes seconds over USB: the title tapped before each keeps
      // «Idle after» (15 s) from closing the page, and draws nothing.
      // One lost on the USB (the knob, 2026-12-12) is asked for again.
      const picture = async (again = 5) => {
        try {
          tap(PORT, title.x + title.w / 2, title.y + title.h / 2)
          await sleep(200 + Math.random() * 1060) // anywhere in the blink, on and off
          // Well under the 15 s, the tap and the wait before it included.
          const frame = snap(PORT, { deadlineMs: 10000 })
          if (ui()?.page !== "name") throw new Error("the page closed while its picture was taken")
          return frame
        } catch (e) {
          if (!again) throw e
          // The rows of a picture given up still come for a while, and the
          // next tap read them as its answer (the knob, 2026-12-30): the
          // board stops sending once nobody has read for a second.
          await sleep(1500)
          return picture(again - 1)
        }
      }
      const first = await picture()
      let changed = null
      let pair = []
      for (let i = 0; i < 8 && !changed; i++) {
        const next = await picture()
        // Folded, not spread: a whole picture that differs is more numbers
        // than a call takes arguments.
        const box = { x: Infinity, y: Infinity, right: -1, bottom: -1, n: 0 }
        for (let p = 0; p < next.rgb.length; p += 3) {
          if (next.rgb[p] === first.rgb[p] && next.rgb[p + 1] === first.rgb[p + 1] && next.rgb[p + 2] === first.rgb[p + 2]) continue
          const x = (p / 3) % next.width
          const y = Math.floor(p / 3 / next.width)
          box.x = Math.min(box.x, x)
          box.y = Math.min(box.y, y)
          box.right = Math.max(box.right, x)
          box.bottom = Math.max(box.bottom, y)
          box.n++
        }
        if (box.n) {
          changed = box
          pair = [first, next]
        }
      }
      result(
        changed && changed.x > field.x && changed.right < field.x + field.w && changed.y > field.y && changed.bottom < field.y + field.h &&
          changed.n === (changed.right - changed.x + 1) * (changed.bottom - changed.y + 1) && changed.right - changed.x < 8,
        `a cursor blinks in the line, nothing else changes: ${JSON.stringify(changed)}`,
      )
      // The two pictures, to see what else it was.
      if (failed) pair.forEach((frame, i) => writePng(frame, path.join(OUT_DIR, `${PORT}-${i + 1}.png`)))
    }
  } finally {
    release(PORT)
    await sleep(300)
    page = ui()
    if (page?.page === "name") await tapItem(page, "Cancel")
  }
  page = ui()
  result(page?.page === "main", "«Cancel» goes back to the main page")
  console.log(failed ? `FAIL - the settings' keyboard on ${PORT}` : `PASS - the settings' keyboard on ${PORT}`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(`FAIL - ${e.message}`)
  process.exit(1)
})
