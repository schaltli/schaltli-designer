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

// --- Deploy (spec decision 7, device contract §2.16)

/** The DDF feature a device declares once it has its settings screen. */
export const DEVICE_SETTINGS_FEATURE = "device-settings"

/** Whether some button, key or swipe of the project opens the device settings. */
export function projectOpensDeviceSettings(project: unknown): boolean {
  let found = false
  const seen = new Set<object>()
  const walk = (value: unknown) => {
    if (found || value === null || typeof value !== "object" || seen.has(value)) return
    seen.add(value)
    if (Array.isArray(value)) {
      for (const item of value) walk(item)
      return
    }
    const record = value as Record<string, unknown>
    if (record.type === OPEN_DEVICE_SETTINGS || record.type === LEGACY_SETUP_MODE_ACTION) {
      found = true
      return
    }
    for (const key of Object.keys(record)) walk(record[key])
  }
  walk((project as { screens?: unknown })?.screens)
  walk((project as { hardwareButtons?: unknown })?.hardwareButtons)
  return found
}

/**
 * What a project asks of a device's settings - the button, the PIN - named
 * for the message, or null where it asks nothing.
 */
export function deviceSettingsFeature(project: { screens?: unknown; settings?: { settingsPin?: unknown } }): { feature: string; label: string } | null {
  const parts = [
    ...(projectOpensDeviceSettings(project) ? ["the settings button"] : []),
    ...(exportedSettingsPin(project.settings?.settingsPin) ? ["the settings PIN"] : []),
  ]
  return parts.length > 0 ? { feature: DEVICE_SETTINGS_FEATURE, label: parts.join(" and ") } : null
}

/**
 * Deploy's warning for a project with no way to the settings but the hold
 * (decision 7). A warning, never a refusal. The PaperS3 holds ten seconds
 * on its top-left quarter, every other device five anywhere.
 */
export function noSettingsButtonNote(project: { screens?: unknown; settings?: { deviceId?: unknown } }): string | null {
  if (projectOpensDeviceSettings(project)) return null
  const hold = project.settings?.deviceId === "m5stack-papers3" ? "a 10 s hold on the top-left quarter" : "a 5 s hold"
  return `No settings button - the device opens its settings on ${hold}.`
}

/**
 * What Deploy says when the chosen device's firmware has no settings screen
 * yet: it skips the action and asks no PIN. A note, not a refusal - such a
 * firmware still has its setup access point, unguarded as before.
 */
export function deviceSettingsUnknownNote(
  project: { screens?: unknown; settings?: { settingsPin?: unknown } },
  deviceName: string,
  deviceFeatures: readonly string[] | null,
): string | null {
  const need = deviceSettingsFeature(project)
  if (!need || deviceFeatures === null || deviceFeatures.includes(DEVICE_SETTINGS_FEATURE)) return null
  return `"${deviceName}" has no device settings screen yet: ${need.label} will do nothing there. Update its firmware or app to get them.`
}
