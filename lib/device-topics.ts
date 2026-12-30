import type { Topic } from "@/components/project-editor"
import { splitTopicPath } from "@/lib/json-path"
import { usedTopics } from "@/lib/topic-usage"

// Device topics (device contract §2.18, #97): values the device itself
// supplies, such as how full its own cell is. Its DDF lists them in
// `deviceTopics`; the project keeps one it reads in `topics[]` with
// `device: true`. Read-only, and never on the broker - which makes them local
// for everyone who asks lib/local-topics.ts whether to subscribe or publish.
// The declaration decides, not the name: a broker's own topic called the same
// stays a broker topic.

/** Where a project reads one its device does not supply. */
export const NOT_SUPPLIED = "Not supplied by this device: what reads it stays empty."

/** One entry of the DDF's `deviceTopics`. */
export interface DeviceTopic {
  topic: string
  /** What the device sends. `boolean` is «true» or «false», a text to the project. */
  type: "numeric" | "text" | "boolean"
  unit?: string
  /** What the preview shows; the first is its value there. */
  examples?: string[]
}

/** The DDF's list as the designer takes it: entries without a usable name are left out. */
export function readDeviceTopics(raw: unknown): DeviceTopic[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: DeviceTopic[] = []
  for (const entry of raw) {
    const topic = entry && typeof entry === "object" ? (entry as Record<string, unknown>).topic : undefined
    if (typeof topic !== "string" || topic === "" || /[\s#+]/.test(topic) || seen.has(topic)) continue
    seen.add(topic)
    const { type, unit, examples } = entry as Record<string, unknown>
    out.push({
      topic,
      type: type === "numeric" || type === "boolean" ? type : "text",
      ...(typeof unit === "string" && unit ? { unit } : {}),
      ...(Array.isArray(examples) ? { examples: examples.map(String) } : {}),
    })
  }
  return out
}

/** The project's topic for one the device offers. */
export function projectTopicOf(offered: DeviceTopic): Omit<Topic, "id"> {
  return { topic: offered.topic, type: offered.type === "numeric" ? "numeric" : "text", examples: [...(offered.examples ?? [])], device: true }
}

/**
 * What the device offers and the project does not have yet. One whose name
 * the project uses for a topic of its own is not offered: values are kept by
 * name, and there can be one of each.
 */
export function offeredDeviceTopics(topics: readonly Topic[], offered: readonly DeviceTopic[] | undefined): DeviceTopic[] {
  const names = new Set(topics.map((t) => t.topic))
  return (offered ?? []).filter((d) => !names.has(d.topic))
}

/** A name written somewhere, declared as the device's where the device offers it; undefined, not one of its. */
export function deviceTopicNamed(name: string, offered: readonly DeviceTopic[] | undefined): Omit<Topic, "id"> | undefined {
  const found = (offered ?? []).find((d) => d.topic === name)
  return found && projectTopicOf(found)
}

export function isDeviceTopic(topics: readonly Topic[] | undefined, name: string | undefined): boolean {
  if (!name) return false
  const bare = splitTopicPath(name).topic
  return (topics ?? []).some((t) => t.device === true && t.topic === bare)
}

/** Whether the device with this list supplies the topic. */
export function suppliedBy(offered: readonly DeviceTopic[] | undefined, topic: string): boolean {
  return (offered ?? []).some((d) => d.topic === topic)
}

/** The device topics something in the project reads and a device with this list does not supply. */
export function missingDeviceTopics(project: Omit<Parameters<typeof usedTopics>[0], "topics"> & { topics?: Topic[] }, offered: readonly DeviceTopic[] | undefined): string[] {
  const names = (project.topics ?? []).filter((t) => t.device === true && !suppliedBy(offered, t.topic)).map((t) => t.topic)
  if (names.length === 0) return []
  const used = usedTopics(project)
  return names.filter((name) => used.has(name))
}

/**
 * What Deploy says of device topics the chosen device does not supply. It
 * never refuses for them (decision 7): what reads them stays empty.
 * `released`: what the description the project was made with lists - a
 * newer firmware or app than the device runs; `updates`: Deploy installs that release first.
 */
export function deviceTopicsNote(input: {
  device: string
  platform?: "firmware" | "android"
  missing: readonly string[]
  released: readonly DeviceTopic[] | undefined
  updates: boolean
}): string | null {
  const byRelease = (t: string) => suppliedBy(input.released, t)
  const missing = input.updates ? input.missing.filter((t) => !byRelease(t)) : input.missing
  if (missing.length === 0) return null
  const them = missing.length === 1 ? "it" : "them"
  const more = missing.every(byRelease) ? (input.platform === "android" ? ` A newer app supplies ${them}.` : ` A newer firmware supplies ${them}.`) : ""
  return `"${input.device}" does not supply ${missing.join(" and ")}. What reads ${them} stays empty.${more}`
}

/** The project's topics and, after them, what the device offers beside: what a picker of a value shows. */
export function withOfferedTopics(topics: readonly Topic[], offered: readonly DeviceTopic[] | undefined): Topic[] {
  return [...topics, ...offeredDeviceTopics(topics, offered).map((d) => ({ ...projectTopicOf(d), id: `topic_${d.topic}` }))]
}

/** The project's topics with every device topic it reads declared. The same list where none is missing. */
export function withReadDeviceTopics(project: Omit<Parameters<typeof usedTopics>[0], "topics"> & { topics: Topic[]; settings?: { deviceTopics?: DeviceTopic[] } }): Topic[] {
  const offered = offeredDeviceTopics(project.topics, project.settings?.deviceTopics)
  if (offered.length === 0) return project.topics
  const used = usedTopics(project)
  const read = offered.filter((d) => used.has(d.topic))
  return read.length === 0 ? project.topics : withOfferedTopics(project.topics, read)
}
