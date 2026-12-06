/**
 * The Clock control (docs/2026-12-06-clock.md): its styles, its properties
 * and their normalizer, the shape each style keeps, and the time the
 * designer shows it at.
 *
 * Pure apart from designerClockNow, which reads the browser's clock or the
 * tests' fixed time; the time arithmetic itself is lib/clock-time.ts.
 */
import { parseClock } from "@/lib/clock-time"

export const CLOCK_STYLES = ["pressure", "roadster", "cockpit", "rally", "vfd", "engraving", "bluered", "modern", "flip", "text"] as const

export type ClockStyle = (typeof CLOCK_STYLES)[number]

/** The labels the property panel shows (decision 13), English as every label of the designer. */
export const CLOCK_STYLE_LABELS: Record<ClockStyle, string> = {
  pressure: "Pressure gauge",
  roadster: "Roadster",
  cockpit: "Cockpit",
  rally: "Rally",
  vfd: "VFD",
  engraving: "Engraving",
  bluered: "Blue and red",
  modern: "Modern",
  flip: "Flip clock",
  text: "Text",
}

export type ClockDateFormat = "short" | "medium" | "long"
export type ClockDatePosition = "before" | "after" | "below"

export interface ClockProps {
  style: ClockStyle
  showDate: boolean
  showSeconds: boolean
  /** Flip clock only. */
  animation: boolean
  /** Text only. */
  dateFormat: ClockDateFormat
  datePosition: ClockDatePosition
}

export function isClockStyle(s: unknown): s is ClockStyle {
  return typeof s === "string" && (CLOCK_STYLES as readonly string[]).includes(s)
}

/** A clock's properties with every default filled in (spec, «Data model»). */
export function normalizeClock(p: Record<string, any> | undefined): ClockProps {
  const q = p ?? {}
  return {
    style: isClockStyle(q.style) ? q.style : "modern",
    showDate: q.showDate === true,
    showSeconds: q.showSeconds === true,
    animation: q.animation !== false,
    dateFormat: q.dateFormat === "short" || q.dateFormat === "long" ? q.dateFormat : "medium",
    datePosition: q.datePosition === "after" || q.datePosition === "below" ? q.datePosition : "before",
  }
}

/**
 * Width over height a style keeps (decision 14), or null where the object
 * may take any shape (Text). A dial is round; the digit styles are as wide
 * as their digits need.
 */
export function clockAspect(p: Pick<ClockProps, "style" | "showSeconds" | "showDate">): number | null {
  switch (p.style) {
    case "text":
      return null
    case "vfd":
      return 2
    case "flip":
      return p.showDate ? 200 / 170 : 200 / 130
    default:
      return 1
  }
}

/** A new clock's size: Modern without date and seconds (spec, «Data model»). */
export const CLOCK_DEFAULT_SIZE = { width: 160, height: 160 }

/** The size an object takes when its style changes: its width kept, its height from the style's shape. */
export function clockSizeFor(p: Pick<ClockProps, "style" | "showSeconds" | "showDate">, width: number, height: number): { width: number; height: number } {
  const aspect = clockAspect(p)
  if (aspect === null) return { width, height }
  return { width, height: Math.max(1, Math.round(width / aspect)) }
}

/**
 * The global the tests set for a fixed time: an RFC 3339 payload as
 * `schaltli/clock` carries it, or "none" for a display that has not heard
 * the time yet. Unset, the designer shows the browser's time (decision 11).
 */
export const CLOCK_TEST_GLOBAL = "__schaltliClock"

/** Local seconds since 1970 the designer shows a clock at; null for «no time». */
export function designerClockNow(): number | null {
  const fixed = typeof window !== "undefined" ? (window as unknown as Record<string, unknown>)[CLOCK_TEST_GLOBAL] : undefined
  if (fixed === "none") return null
  if (typeof fixed === "string") {
    const p = parseClock(fixed)
    if (p) return p.utc + p.offset
  }
  const now = new Date()
  return Math.floor(now.getTime() / 1000) - now.getTimezoneOffset() * 60
}

/** A line of a Clock in style Text: lib/clock-time.ts tokens, and what it shows without a time. */
export interface ClockTextLine {
  pattern: string
  none: string
}

/**
 * What a Clock in style Text writes (decisions 11, 15): the time `HH:mm`,
 * `:ss` with the seconds, and with the date the language's short, medium or
 * long pattern before the time, after it, or on a second line. Without a
 * time the time is «--:--» (or «--:--:--») and the date is left out, a
 * second line then empty.
 */
export function clockTextLines(p: Pick<ClockProps, "showDate" | "showSeconds" | "dateFormat" | "datePosition">): ClockTextLine[] {
  const time = p.showSeconds ? "{HH}:{mm}:{ss}" : "{HH}:{mm}"
  const noTime = p.showSeconds ? "--:--:--" : "--:--"
  if (!p.showDate) return [{ pattern: time, none: noTime }]
  const date = `{${p.dateFormat}}`
  switch (p.datePosition) {
    case "after":
      return [{ pattern: `${time}  ${date}`, none: noTime }]
    case "below":
      return [
        { pattern: time, none: noTime },
        { pattern: date, none: "" },
      ]
    default:
      return [{ pattern: `${date}  ${time}`, none: noTime }]
  }
}
