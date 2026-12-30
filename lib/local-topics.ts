import type { Topic } from "@/components/project-editor"
import { splitTopicPath } from "@/lib/json-path"

// Local topics (docs/2026-10-13-local-topics.md): a topic declared with
// `local: true` is kept by the display itself - never published, never
// subscribed. Whether a name is one is decided by its declaration alone
// (decision 1), so a real topic can never be taken for a local one by its
// name, and a name nobody declared is never local. A topic the device
// supplies itself (`device: true`, lib/device-topics.ts) is as much its own,
// so it is local here too - but no local topic to Deploy, which would refuse
// a device for it.

export function isLocalTopic(topics: readonly Topic[] | undefined, name: string | undefined): boolean {
  if (!name) return false
  const bare = splitTopicPath(name).topic
  return (topics ?? []).some((t) => (t.local === true || t.device === true) && t.topic === bare)
}

// What Deploy asks of a device for a project with local topics: the feature
// its description must declare (device contract §2.9), and the topics named
// for the message. Any declared local topic, used or not.
export function localTopicsFeature(topics: readonly Topic[] | undefined): { feature: string; label: string } | null {
  const names = (topics ?? []).filter((t) => t.local === true && t.topic).map((t) => t.topic)
  return names.length > 0 ? { feature: LOCAL_TOPICS_FEATURE, label: `local topics (${names.join(", ")})` } : null
}

export const LOCAL_TOPICS_FEATURE = "local-topics"

// The value each local topic starts with: its `initial`, where it has one. For
// a device topic, in the preview, its first example.
export function localInitialValues(topics: readonly Topic[] | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const t of topics ?? []) {
    const value = t.device === true ? t.examples?.[0] : t.local === true ? t.initial : undefined
    if (t.topic && value !== undefined && value !== "") out[t.topic] = value
  }
  return out
}
