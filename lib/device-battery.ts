// The display's own battery (docs/2026-12-29-device-battery.md, #97): the one
// file of the designer that names it. Always called «Display battery», never
// «battery» alone: in a project that word means the one on the broker, and
// whoever builds it does not think of the one in the display (the user,
// 2026-12-30). So a project has it only once it is switched on in Settings ›
// Topics - then its two device topics are in `topics[]` (lib/device-topics.ts),
// and that is the whole state: no setting of its own.

import type { ProjectAsset, ScreenObject, Topic } from "@/components/project-editor"
import { blockIconAssetId, blockTable, type BlockIcon } from "@/lib/bausteine"
import type { ControlPalette } from "@/lib/control-palette"
import { projectTopicOf, suppliedBy, type DeviceTopic } from "@/lib/device-topics"
import type { CatalogEntry } from "@/lib/ha-discovery"
import type { LiveValue } from "@/lib/live-value"
import { usedTopics } from "@/lib/topic-usage"

export const DISPLAY_BATTERY = "Display battery"
/** What the switch says it is. */
export const BATTERY_EXPLAINED = "How full the battery built into or connected to the display is, and whether it charges. Not a battery whose values come over MQTT."
/** Where a project reads it without having it switched on. */
export const SWITCHED_OFF = `${DISPLAY_BATTERY} is off in Settings › Topics: what reads it stays empty.`
export const BATTERY_TOPIC = "device/battery"
export const CHARGING_TOPIC = "device/charging"
const TOPICS = [BATTERY_TOPIC, CHARGING_TOPIC]

/** Whether the device with this list can measure its battery. */
export const suppliesBattery = (offered: readonly DeviceTopic[] | undefined): boolean => suppliedBy(offered, BATTERY_TOPIC)

/** Whether the project has it switched on. */
export const batteryOn = (topics: readonly Topic[] | undefined): boolean => (topics ?? []).some((t) => t.device === true && t.topic === BATTERY_TOPIC)

/** The project's topics of its own under these names: values are kept by name, so there can be one of each. */
export const batteryNamesTaken = (topics: readonly Topic[] | undefined, offered: readonly DeviceTopic[] | undefined): string[] =>
  (topics ?? []).filter((t) => !t.device && TOPICS.includes(t.topic) && suppliedBy(offered, t.topic)).map((t) => t.topic)

/** The project's topics with it switched on: what the device offers of the two. */
export function withBattery(topics: readonly Topic[], offered: readonly DeviceTopic[] | undefined): Topic[] {
  const missing = (offered ?? []).filter((d) => TOPICS.includes(d.topic) && !topics.some((t) => t.topic === d.topic))
  return [...topics, ...missing.map((d) => ({ ...projectTopicOf(d), id: `topic_${d.topic}` }))]
}

/** And switched off. What reads them keeps its binding and stays empty. */
export const withoutBattery = (topics: readonly Topic[]): Topic[] => topics.filter((t) => !(t.device && TOPICS.includes(t.topic)))

/** The names of the two that something in the project reads. */
export function batteryTopicsRead(project: Parameters<typeof usedTopics>[0]): string[] {
  const used = usedTopics(project)
  return TOPICS.filter((t) => used.has(t))
}

// Material Design Icons (Apache-2.0), kept here instead of asked of the icon
// service: this prebuilt is there with no network too.
const BODY = "8V6h8m.67-2H15V2H9v2H7.33A1.33 1.33 0 0 0 6 5.33v15.34C6 21.4 6.6 22 7.33 22h9.34A1.33 1.33 0 0 0 18 20.67V5.33C18 4.6 17.4 4 16.67 4"
const icon = (name: string, path: string): BlockIcon => {
  const data = `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24"><path fill="currentColor" d="${path}"/></svg>`)}`
  return { name, data, size: data.length }
}
const FULL = icon("mdi:battery", "M16.67 4H15V2H9v2H7.33A1.33 1.33 0 0 0 6 5.33v15.34C6 21.4 6.6 22 7.33 22h9.34A1.33 1.33 0 0 0 18 20.67V5.33C18 4.6 17.4 4 16.67 4")
/** From which percent each shows, fullest first. A rule for the empty one too, not an Otherwise: that is what a device too old for live icons would always draw. */
const LEVELS: { from: number; icon: BlockIcon }[] = [
  { from: 90, icon: FULL },
  { from: 70, icon: icon("mdi:battery-80", `M16 9H${BODY}`) },
  { from: 50, icon: icon("mdi:battery-60", `M16 12H${BODY}`) },
  { from: 30, icon: icon("mdi:battery-40", `M16 14H${BODY}`) },
  { from: 10, icon: icon("mdi:battery-20", `M16 17H${BODY}`) },
  { from: 0, icon: icon("mdi:battery-outline", `M16 20H${BODY}`) },
]
const BOLT = icon("mdi:lightning-bolt", "M11 15H6l7-14v8h5l-7 14z")

/** What the Prebuilt row shows. */
export const BATTERY_ROW_ICON = FULL.data

/** Its place in the Prebuilt tab, as an entry the editor can hold like any other. */
export const BATTERY_ENTRY: CatalogEntry = { id: "device battery", component: "device", name: DISPLAY_BATTERY, label: DISPLAY_BATTERY, controls: [] }

type Piece = Omit<ScreenObject, "id" | "zIndex">

/**
 * The prebuilt: how full it is as an icon, and a bolt while it charges, side
 * by side. No number: beside a number any such icon reads as a value of the
 * broker's (decision 16). With no value both draw nothing. `sized`
 * gives an icon the size it has on this device.
 */
export function batteryPrebuilt(input: { topics: readonly Topic[]; assets: readonly ProjectAsset[]; palette: ControlPalette; sized: (icon: Piece) => Piece }): { table: Piece; assets: ProjectAsset[] } {
  const brought: ProjectAsset[] = []
  // One the project has already is used as it is.
  const assetOf = (i: BlockIcon): string => {
    const there = input.assets.find((a) => a.type === "icon" && a.name === i.name)
    if (there) return there.id
    const id = blockIconAssetId(i.name)
    if (!brought.some((a) => a.id === id)) brought.push({ id, type: "icon", name: i.name, data: i.data, size: i.size })
    return id
  }
  const live = (topic: string, rules: LiveValue["rules"]): Piece => input.sized({
    type: "icon",
    x: 0,
    y: 0,
    width: 24,
    height: 24,
    properties: {
      assetId: rules[0].result.kind === "icon" ? rules[0].result.icon : null,
      iconName: "default",
      iconColor: input.palette.text,
      backgroundColor: "transparent",
      liveIconId: "lv1",
      liveValues: [{ id: "lv1", source: { namespace: "topic", path: topic }, rules } satisfies LiveValue],
    },
  })
  const objects = [
    live(BATTERY_TOPIC, LEVELS.map((l) => ({ op: ">=" as const, operand: String(l.from), result: { kind: "icon" as const, icon: assetOf(l.icon) } }))),
    // Last, so that no gap shows while it is away.
    ...(input.topics.some((t) => t.device && t.topic === CHARGING_TOPIC) ? [live(CHARGING_TOPIC, [{ op: "yes", result: { kind: "icon", icon: assetOf(BOLT) } }])] : []),
  ]
  return { table: blockTable({ objects, topics: [], labelCount: objects.length }), assets: brought }
}
