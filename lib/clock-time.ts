/**
 * The time a Clock shows (docs/2026-12-06-clock.md): the `schaltli/clock`
 * payload parsed, a device's clock set from it and run on, the fields and
 * texts the clock's primitives read, the hands' angles. Pure and integer
 * where it can be, written to be ported: the firmware's
 * src/project/ClockTime and the app's ClockTime.kt run
 * lib/clock-time/vectors.json too.
 */

export type DateLanguage = "de" | "en" | "fr" | "it"
export const DATE_LANGUAGES: DateLanguage[] = ["de", "en", "fr", "it"]

/**
 * A language's names and date patterns, as the device project carries them
 * (decision 16): the device only substitutes tokens, it knows no language.
 * Days Sunday first. The `*Upper` lists are spelled out because a board
 * cannot upper-case «Mär» or «déc».
 */
export interface DateNames {
  dayShort: string[]
  dayShortUpper: string[]
  dayLong: string[]
  monthShort: string[]
  monthShortUpper: string[]
  monthLong: string[]
  /** Patterns for {short}, {medium}, {long}, in the tokens of formatClock. */
  short: string
  medium: string
  long: string
}

const upper = (xs: string[]) => xs.map((x) => x.toUpperCase())
function names(dayShort: string[], dayLong: string[], monthShort: string[], monthLong: string[], short: string, medium: string, long: string): DateNames {
  return { dayShort, dayShortUpper: upper(dayShort), dayLong, monthShort, monthShortUpper: upper(monthShort), monthLong, short, medium, long }
}

export const DATE_NAMES: Record<DateLanguage, DateNames> = {
  de: names(
    ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"],
    ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"],
    ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"],
    ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
    "{dd}.{MM}.",
    "{wd} {d}. {mon}",
    "{WD}, {d}. {MON}",
  ),
  en: names(
    ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
    "{dd}/{MM}",
    "{wd} {d} {mon}",
    "{WD}, {d} {MON}",
  ),
  fr: names(
    ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"],
    ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"],
    ["jan", "fév", "mars", "avr", "mai", "juin", "juil", "août", "sep", "oct", "nov", "déc"],
    ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
    "{dd}/{MM}",
    "{wd} {d} {mon}",
    "{WD} {d} {MON}",
  ),
  it: names(
    ["dom", "lun", "mar", "mer", "gio", "ven", "sab"],
    ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"],
    ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"],
    ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"],
    "{dd}/{MM}",
    "{wd} {d} {mon}",
    "{WD} {d} {MON}",
  ),
}

/** A project's names: its `dateLanguage`, German when missing or unknown. */
export function dateNames(lang: DateLanguage | string | undefined): DateNames {
  return DATE_NAMES[(lang as DateLanguage) in DATE_NAMES ? (lang as DateLanguage) : "de"]
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
const floorDiv = (a: number, b: number) => Math.floor(a / b)

/** Days since 1970-01-01 of a civil date (H. Hinnant's days_from_civil). */
export function daysFromCivil(y: number, m: number, d: number): number {
  y -= m <= 2 ? 1 : 0
  const era = floorDiv(y, 400)
  const yoe = y - era * 400
  const doy = floorDiv(153 * (m + (m > 2 ? -3 : 9)) + 2, 5) + d - 1
  const doe = yoe * 365 + floorDiv(yoe, 4) - floorDiv(yoe, 100) + doy
  return era * 146097 + doe - 719468
}

const RFC3339 = /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:([Zz])|([+-])(\d{2}):(\d{2}))$/

/**
 * A `schaltli/clock` payload: RFC 3339 with an offset (decision 2).
 * Returns unix seconds and the offset in seconds east of UTC, or null when
 * it is not one: no offset, out of range, anything else. Fractions are
 * dropped; a leap second reads as :59.
 */
export function parseClock(payload: string): { utc: number; offset: number } | null {
  const m = RFC3339.exec(payload.trim())
  if (!m) return null
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number)
  if (mo < 1 || mo > 12 || h > 23 || mi > 59 || s > 60) return null
  const dim = mo === 2 && isLeap(y) ? 29 : DAYS_IN_MONTH[mo - 1]
  if (d < 1 || d > dim) return null
  let offset = 0
  if (!m[7]) {
    const oh = Number(m[9]), om = Number(m[10])
    if (oh > 23 || om > 59) return null
    offset = (m[8] === "-" ? -1 : 1) * (oh * 3600 + om * 60)
  }
  const local = daysFromCivil(y, mo, d) * 86400 + h * 3600 + mi * 60 + Math.min(s, 59)
  return { utc: local - offset, offset }
}

/** A device's clock: the local time in ms at a monotonic moment. null = no time yet. */
export type ClockState = { localMs: number; atMs: number } | null

/** Sets the clock from a parsed message received at monotonic `monoMs`. */
export function setClock(p: { utc: number; offset: number }, monoMs: number): ClockState {
  return { localMs: (p.utc + p.offset) * 1000, atMs: monoMs }
}

/** Local seconds now (whole), run on from the last message; null without a time. */
export function clockNow(state: ClockState, monoMs: number): number | null {
  if (!state) return null
  return floorDiv(state.localMs + (monoMs - state.atMs), 1000)
}

export interface ClockFields {
  year: number
  /** 1-12 */
  month: number
  day: number
  /** 0 = Sunday */
  weekday: number
  hour: number
  minute: number
  second: number
}

/** The fields of local seconds since 1970 (H. Hinnant's civil_from_days). */
export function clockFields(local: number): ClockFields {
  const days = floorDiv(local, 86400)
  const secs = local - days * 86400
  const z = days + 719468
  const era = floorDiv(z, 146097)
  const doe = z - era * 146097
  const yoe = floorDiv(doe - floorDiv(doe, 1460) + floorDiv(doe, 36524) - floorDiv(doe, 146096), 365)
  const doy = doe - (365 * yoe + floorDiv(yoe, 4) - floorDiv(yoe, 100))
  const mp = floorDiv(5 * doy + 2, 153)
  const day = doy - floorDiv(153 * mp + 2, 5) + 1
  const month = mp < 10 ? mp + 3 : mp - 9
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0)
  return {
    year,
    month,
    day,
    weekday: ((days % 7) + 11) % 7,
    hour: floorDiv(secs, 3600),
    minute: floorDiv(secs % 3600, 60),
    second: secs % 60,
  }
}

const two = (n: number) => (n < 10 ? "0" : "") + n

/**
 * A primitive's text: `pattern` with its tokens replaced. Tokens: {HH} {mm}
 * {ss} {d} {dd} {MM} {yyyy} {wd} {WD} {wdU} {mon} {MON} {monU}, and
 * {short} {medium} {long} for the language's date patterns. Anything else,
 * an unknown token included, stays as written.
 */
export function formatClock(pattern: string, f: ClockFields, n: DateNames): string {
  const expand = (p: string): string =>
    p.replace(/\{([A-Za-z]+)\}/g, (all, t: string) => {
      switch (t) {
        case "HH": return two(f.hour)
        case "mm": return two(f.minute)
        case "ss": return two(f.second)
        case "d": return String(f.day)
        case "dd": return two(f.day)
        case "MM": return two(f.month)
        case "yyyy": return String(f.year)
        case "wd": return n.dayShort[f.weekday]
        case "WD": return n.dayLong[f.weekday]
        case "wdU": return n.dayShortUpper[f.weekday]
        case "mon": return n.monthShort[f.month - 1]
        case "MON": return n.monthLong[f.month - 1]
        case "monU": return n.monthShortUpper[f.month - 1]
        case "short": return expand(n.short)
        case "medium": return expand(n.medium)
        case "long": return expand(n.long)
        default: return all
      }
    })
  return expand(pattern)
}

/**
 * The hands' angles in degrees, clockwise from 12 (decision 20). With
 * seconds the hour and minute hands move on every second; without, the
 * minute hand moves once a minute and the seconds hand stands at 0.
 */
export function clockAngles(f: ClockFields, withSeconds: boolean): { hour: number; minute: number; second: number } {
  const s = withSeconds ? f.second : 0
  return {
    hour: (((f.hour % 12) * 3600 + f.minute * 60 + s) * 360) / 43200,
    minute: ((f.minute * 60 + s) * 360) / 3600,
    second: s * 6,
  }
}
