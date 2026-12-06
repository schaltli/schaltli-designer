import { test, expect } from "@playwright/test"
import vectors from "../lib/clock-time/vectors.json"
import { DATE_NAMES, clockAngles, clockFields, clockNow, dateNames, formatClock, parseClock, setClock, type DateLanguage } from "../lib/clock-time"

// lib/clock-time.ts against lib/clock-time/vectors.json - the cases the
// firmware and the app run too (docs/2026-12-06-clock.md,
// tasks/clock-todo.md C1). Pure; the suite runs in a browser only because
// every suite does.

test.describe("clock time (shared vectors)", () => {
  test("enough cases that a truncated copy cannot pass", () => {
    expect(vectors.parse.length).toBeGreaterThanOrEqual(20)
    expect(vectors.civil.length).toBeGreaterThanOrEqual(6)
    expect(vectors.format.length).toBeGreaterThanOrEqual(12)
    expect(vectors.runOn.length).toBeGreaterThanOrEqual(5)
    expect(vectors.angles.length).toBeGreaterThanOrEqual(4)
  })

  for (const c of vectors.parse) {
    test(`parse: ${c.name}`, () => {
      const p = parseClock(c.payload)
      if (c.utc === null) expect(p).toBeNull()
      else expect(p).toEqual({ utc: c.utc, offset: c.offset })
    })
  }

  for (const c of vectors.civil) {
    test(`civil: ${c.name}`, () => {
      expect(clockFields(c.local)).toEqual(c.fields)
    })
  }

  for (const c of vectors.format) {
    test(`format: ${c.name}`, () => {
      expect(formatClock(c.pattern, clockFields(c.local), dateNames(c.lang as DateLanguage))).toBe(c.text)
    })
  }

  for (const c of vectors.runOn) {
    test(`run on: ${c.name}`, () => {
      const p = parseClock(c.payload)
      expect(p).not.toBeNull()
      expect(clockNow(setClock(p!, c.setAt), c.readAt)).toBe(c.local)
    })
  }

  test("no time reads as null", () => {
    expect(clockNow(null, 1234)).toBeNull()
  })

  for (const c of vectors.angles) {
    test(`angles: ${c.name}`, () => {
      const a = clockAngles(clockFields(c.local), c.seconds)
      expect(a.hour).toBeCloseTo(c.hour, 9)
      expect(a.minute).toBeCloseTo(c.minute, 9)
      expect(a.second).toBeCloseTo(c.second, 9)
    })
  }

  test("the vectors carry the designer's names, for the devices' tests", () => {
    expect(vectors.names).toEqual(DATE_NAMES)
  })

  test("every language has seven days and twelve months, Sunday first", () => {
    for (const lang of ["de", "en", "fr", "it"] as const) {
      const n = dateNames(lang)
      for (const k of ["dayShort", "dayShortUpper", "dayLong"] as const) expect(n[k]).toHaveLength(7)
      for (const k of ["monthShort", "monthShortUpper", "monthLong"] as const) expect(n[k]).toHaveLength(12)
    }
    expect(dateNames("de").dayLong[0]).toBe("Sonntag")
    expect(dateNames(undefined).dayLong[0]).toBe("Sonntag")
  })
})
