import { test, expect } from "@playwright/test"
import path from "path"
import zlib from "zlib"

// hil/usb-snap.js reads a board's screen over USB (firmware hil-snap,
// TestInterfaceSwitch.h): one line a row, each with its CRC-32. A byte lost
// on the S3's own USB breaks a row now and then; what the reader does then
// decides whether the picture is right. Here with made-up answers - the
// board itself is checked in hil/waveshare4v3b/first-setup.js (2026-12-07).

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { parse, fillFrom, bmpToRgb } = require(path.join(__dirname, "..", "hil", "usb-snap.js"))

const W = 4
const H = 3

// A row of RGB565 pixels, little-endian, all of one value.
const rowOf = (px: number) => {
  const b = Buffer.alloc(W * 2)
  for (let x = 0; x < W; x++) b.writeUInt16LE(px, 2 * x)
  return b
}
const crc = (b: Buffer) => (zlib.crc32(b) >>> 0).toString(16).padStart(8, "0")
const pxLine = (y: number, b: Buffer, check = crc(b)) => `[hil] px ${y} ${check} ${b.toString("base64")}`
// The board's answer to hil-snap: rows 0..H-1 of `values`; `broken` rows
// carry a wrong check, as a row that lost a byte does.
const answer = (values: number[], mode: "copy" | "live", broken: number[] = []) =>
  [
    `[hil] snap ${W} ${H} ${mode}`,
    ...values.map((v, y) => pxLine(y, rowOf(v), broken.includes(y) ? "00000000" : undefined)),
    "[hil] snap end",
  ].join("\n")

test("a whole answer becomes the picture, RGB565 widened as /snapshot.bmp does", () => {
  const frame = parse(answer([0xffff, 0xf800, 0x001f], "copy"))
  expect(frame.error).toBeUndefined()
  expect([frame.width, frame.height]).toEqual([W, H])
  expect([...frame.rgb.subarray(0, 3)]).toEqual([255, 255, 255])
  expect([...frame.rgb.subarray(W * 3, W * 3 + 3)]).toEqual([255, 0, 0])
  expect([...frame.rgb.subarray(2 * W * 3, 2 * W * 3 + 3)]).toEqual([0, 0, 255])
})

test("other output between the rows does no harm, a row with a wrong check is missing", () => {
  const text = answer([1, 2, 3], "copy", [1]).replace("[hil] px 2", "[touch] up 10,10\n[hil] px 2")
  const frame = parse(text)
  expect(frame.error).toMatch(/1 of 3 rows missing/)
  expect(frame.partial.copy).toBe(true)
  expect(frame.partial.rows[0]).toBeTruthy()
  expect(frame.partial.rows[1]).toBeUndefined()
  expect(frame.partial.rows[2]).toBeTruthy()
})

test("from the board's copy, the missing row asked for again completes the same picture", () => {
  const partial = parse(answer([1, 2, 3], "copy", [1])).partial
  const again = ["[hil] snap rows 1 1 copy", pxLine(1, rowOf(2)), "[hil] snap end"].join("\n")
  const frame = fillFrom(again, partial)
  expect(frame.error).toBeUndefined()
  expect(frame.rgb.length).toBe(W * H * 3)
})

test("rows sent from the live canvas are never laid into a frozen picture", () => {
  const partial = parse(answer([1, 2, 3], "copy", [1])).partial
  // A board that lost its copy answers «live»: those rows may be of a newer picture.
  const again = ["[hil] snap rows 1 1 live", pxLine(1, rowOf(9)), "[hil] snap end"].join("\n")
  expect(fillFrom(again, partial).error).toMatch(/1 of 3 rows missing/)
})

test("without a copy, an earlier try fills the gaps only if the screen stood still", () => {
  const first = parse(answer([1, 2, 3], "live", [1])).partial
  // The screen stood still: rows 0 and 2 are the same, row 1 of the first try is taken.
  const still = parse(answer([1, 2, 3], "live", [0]), first)
  expect(still.error).toBeUndefined()
  // A cursor blinked in row 2: nothing of the first try is taken.
  const moved = parse(answer([1, 2, 7], "live", [0]), first)
  expect(moved.error).toMatch(/1 of 3 rows missing or broken \(first 0\)/)
})

test("a lost head line is told apart from firmware without hil-snap", () => {
  const headless = answer([1, 2, 3], "copy").split("\n").slice(1).join("\n")
  expect(parse(headless).error).toMatch(/got lost/)
})

test("firmware without hil-snap, or no canvas yet, is said so", () => {
  expect(parse("[hil] refused: something").error).toMatch(/without hil-snap/)
  expect(parse("").error).toBe("no answer")
  expect(parse("[hil] snap none").error).toMatch(/snap none/)
})

test("/snapshot.bmp is read into the same pixels, bottom-up rows and BGR undone", () => {
  // 2 x 2, 24 bit: rows padded to 4 bytes, the bottom row first.
  const rowSize = 8
  const bmp = Buffer.alloc(54 + 2 * rowSize)
  bmp.write("BM", 0, "ascii")
  bmp.writeUInt32LE(54, 10)
  bmp.writeInt32LE(2, 18)
  bmp.writeInt32LE(2, 22)
  bmp.writeUInt16LE(24, 28)
  // Bottom row: blue, green. Top row: red, white.
  bmp.set([255, 0, 0, 0, 255, 0], 54)
  bmp.set([0, 0, 255, 255, 255, 255], 54 + rowSize)
  const { width, height, rgb } = bmpToRgb(bmp)
  expect([width, height]).toEqual([2, 2])
  expect([...rgb]).toEqual([255, 0, 0, 255, 255, 255, 0, 0, 255, 0, 255, 0])
})
