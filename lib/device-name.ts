// A device's own name (docs/2026-12-02-device-name-and-commands.md, #87):
// its DHCP hostname and the address of its commands
// (schaltli/cmnd/device/<name>, #88). It belongs to the device, not to a
// project - one project runs on the kitchen's display and the bathroom's.
//
// The rules are the firmware's src/settings/DeviceName.h and the app's
// DeviceName.kt word for word, each tested against the same table of cases
// (e2e/device-name.spec.ts): 1 to 63 characters of a-z, 0-9 and '-', no '-'
// at either end, not "all". A name that breaks them is refused with its
// reason, never rewritten.

import { TOPIC_PREFIX } from "./topic-prefix"

export const DEVICE_NAME_MAX = 63

export type DeviceNameProblem = "none" | "too-long" | "bad-character" | "hyphen" | "reserved" | "taken"

// The device's own words: it answers name/set with the same ones.
export const DEVICE_NAME_REASONS: Record<DeviceNameProblem, string> = {
  none: "",
  "too-long": "At most 63 characters",
  "bad-character": "Only a-z, 0-9 and -",
  hyphen: "Not at the start or end: -",
  reserved: '"all" is reserved',
  taken: "Another device is named the same",
}

const allowed = (c: string) => (c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c === "-"

// What is wrong with a name, or "none". Empty is "none": it means the default.
export function checkDeviceName(name: string): DeviceNameProblem {
  if (name === "") return "none"
  if (![...name].every(allowed)) return "bad-character"
  if (name.length > DEVICE_NAME_MAX) return "too-long"
  if (name.startsWith("-") || name.endsWith("-")) return "hyphen"
  if (name === "all") return "reserved"
  return "none"
}

// The name of a device given none: its client id (the instance id in its
// topics) in lower case.
export function defaultDeviceName(instanceId: string): string {
  const lower = instanceId.toLowerCase()
  if (lower !== "" && checkDeviceName(lower) === "none") return lower
  const usable = [...lower].filter((c) => allowed(c) && c !== "-").join("").slice(-12)
  return usable === "" ? "schaltli" : `schaltli-${usable}`
}

// The name a device goes by: the one its hello names, or its default when it
// names none or one that is not a name (an older app sent the phone's model).
export function effectiveDeviceName(helloName: string | undefined, instanceId: string): string {
  return helloName && checkDeviceName(helloName) === "none" ? helloName : defaultDeviceName(instanceId)
}

export interface NamedDevice {
  instanceId: string
  name?: string
  online: boolean
}

// Whether `requested` may be given to the device `instanceId`: the rules,
// then no other device that is online may carry it. An offline device's
// name may be taken - that is how a display is replaced.
export function deviceNameProblem(requested: string, instanceId: string, devices: Iterable<NamedDevice>): DeviceNameProblem {
  const rules = checkDeviceName(requested)
  if (rules !== "none") return rules
  const wanted = requested === "" ? defaultDeviceName(instanceId) : requested
  for (const d of devices) {
    if (d.instanceId === instanceId || !d.online) continue
    if (effectiveDeviceName(d.name, d.instanceId) === wanted) return "taken"
  }
  return "none"
}

// Where a device's commands go.
export const deviceCommandTopic = (name: string) => `${TOPIC_PREFIX}/cmnd/device/${name}`
