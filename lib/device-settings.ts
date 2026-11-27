/**
 * Device settings (docs/2026-11-18-device-settings.md): every device has a
 * settings screen of its own, drawn by its firmware. A project opens it with
 * the action «Open device settings».
 *
 * The action was `goto-setup-mode` («Enter setup mode») until 2026-11-27,
 * when it still started the device's access point. Projects saved with the
 * old id get the new one on open (migrateProject in lib/object-types.ts);
 * devices understand both ids, so a project already on a device keeps
 * working.
 */

export const OPEN_DEVICE_SETTINGS = "open-device-settings"
export const OPEN_DEVICE_SETTINGS_LABEL = "Open device settings"

/** The id the action had before; only ever read, never written. */
export const LEGACY_SETUP_MODE_ACTION = "goto-setup-mode"

/**
 * Renames the old action id wherever an action sits - a button's
 * `properties.action`, a screen's `buttonActions`, the project's default
 * button actions, a swipe - by walking the whole project: the old id is a
 * string nothing else uses, and an action is any object whose `type` is it.
 * In place; returns whether anything changed. Idempotent.
 */
export function migrateSetupModeAction(project: unknown): boolean {
  let changed = false
  const seen = new Set<object>()
  const walk = (value: unknown) => {
    if (value === null || typeof value !== "object" || seen.has(value)) return
    seen.add(value)
    if (Array.isArray(value)) {
      for (const item of value) walk(item)
      return
    }
    const record = value as Record<string, unknown>
    if (record.type === LEGACY_SETUP_MODE_ACTION) {
      record.type = OPEN_DEVICE_SETTINGS
      changed = true
    }
    for (const key of Object.keys(record)) walk(record[key])
  }
  walk(project)
  return changed
}

// --- The settings PIN (spec decision 8)

export const SETTINGS_PIN_MIN = 4
export const SETTINGS_PIN_MAX = 6

/** What is wrong with a PIN as typed, or null: empty (none) or 4 to 6 digits. */
export function settingsPinProblem(pin: string): string | null {
  if (pin === "") return null
  if (!/^\d+$/.test(pin)) return "Digits only"
  if (pin.length < SETTINGS_PIN_MIN || pin.length > SETTINGS_PIN_MAX) return `${SETTINGS_PIN_MIN} to ${SETTINGS_PIN_MAX} digits, or empty for none`
  return null
}

/** The PIN a device gets, or undefined for none - also for one that is not valid. */
export function exportedSettingsPin(pin: unknown): string | undefined {
  return typeof pin === "string" && pin !== "" && settingsPinProblem(pin) === null ? pin : undefined
}
