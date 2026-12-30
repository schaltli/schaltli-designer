/**
 * Shared per-object render dispatch for a read-only (no selection/hover)
 * screen render: the headless HIL test harness (app/test-render/page.tsx)
 * and screen thumbnails (components/screens-panel) both need exactly this -
 * draw every object in a screen, in z-order, with no interactive chrome -
 * so it lives in one place instead of two copies that can drift apart.
 * canvas.tsx's own interactive drawObject() is deliberately NOT unified
 * with this: it also draws selection handles, hover state, and the
 * unsupported-object-type warning badge, none of which a read-only render
 * needs.
 */

import { renderEnergyDiagram, type EnergyMotion } from "@/components/canvas/renderers/render-energy-diagram"
import { chartDateFontSize, chartFontSize, renderChart, type ChartRenderOptions } from "@/components/canvas/renderers/render-chart"
import { chartPreview } from "@/lib/chart-preview"
import type { TimeRange } from "@/lib/chart"
import { combinedSources, computeCombined, type CombinedTopic } from "@/lib/combined-topics"
import { isLocalTopic } from "@/lib/local-topics"
import { suppliedBy, type DeviceTopic } from "@/lib/device-topics"
import { isTested, type LiveValueTest } from "@/lib/live-value-test"
import type { LiveValue } from "@/lib/live-value"
import type { ScreenObject, ProjectFont, ProjectAsset, Topic } from "@/components/project-editor"
import type { BDFFont } from "@/lib/bdffont"
import { parse, referencedTopics, type PlaceholderScope, type Separators } from "@/lib/placeholders"
import { iconAsDrawn, liveValuesOf } from "@/lib/object-text"

export { liveValuesOf, objectText } from "@/lib/object-text"
import { renderLabel } from "@/components/canvas/renderers/render-label"
import { renderArcLevel } from "@/components/canvas/renderers/render-arc-level"
import { renderLevelIndicator } from "@/components/canvas/renderers/render-level-indicator"
import { renderBox } from "@/components/canvas/renderers/render-box"
import { renderLine } from "@/components/canvas/renderers/render-line"
import { renderMqttDataLine } from "@/components/canvas/renderers/render-mqtt-data-line"
import { renderIcon } from "@/components/canvas/renderers/render-icon"
import { renderSoftwareButton } from "@/components/canvas/renderers/render-software-button"
import { renderSwitch } from "@/components/canvas/renderers/render-switch"
import { renderToggleButton } from "@/components/canvas/renderers/render-toggle-button"
import { renderCamera } from "@/components/canvas/renderers/render-camera"
import { renderClock } from "@/components/canvas/renderers/render-clock"
import { renderTextField } from "@/components/canvas/renderers/render-text-field"
import { renderTimeField } from "@/components/canvas/renderers/render-time-field"
import { sortChildrenByZIndex } from "@/lib/object-order"
import { applyColorDepth } from "@/lib/color-depth"
import { barLayout, clampScroll, cornerInset, dividerRect, entryRect, markerRect, scrollToShow } from "@/lib/navigator"
import { BACK_ARROW_ASSETS, entryLook, markerBox, navigatorEntries, navigatorEntryObjects, THEME_SWITCH_ASSETS, themeSwitchAt, themeSwitchObjects, type EntryScreen } from "@/lib/navigator-entries"
import { freeBackground, panelBackground, panelClip } from "@/lib/object-groups"
import { extractJsonField, splitTopicPath } from "@/lib/json-path"
import { areaShape, clipCanvasTo, clipsContents, clipsOf } from "@/lib/clip"

// The live-editing preview value for a topic: its first example, or a
// placeholder when there's no topic/no examples/the example is blank after
// trimming. Shared by canvas.tsx (the interactive editor) and
// ScreenThumbnail (components/screens-panel) so they can't drift apart -
// they did once already: the thumbnail had its own simplified version that
// returned "" instead of the "Topic X has no Examples" placeholder for a
// blank first example, so a field bound to a topic whose first example was
// "" (a real case - the MQTT field test topics intentionally start with a
// blank example) rendered with no visible text in the thumbnail while the
// real canvas showed the placeholder (2026-07-22 finding). app/test-render/
// page.tsx has its own variant instead of using this one - it additionally
// supports per-call topicOverrides for HIL testing, a concept the live
// editor and thumbnails don't have.
//
// `topicName` may be a plain topic string or a "<topic>#<path>" composite
// referencing one field of a "json"-type topic's payload (see
// lib/json-path.ts) - ProjectLoader::getTopicValue on the firmware side
// resolves the same composite string the same way, so a value that looks
// right here is what the real device will actually extract too.
export function getPreviewValueFromTopic(topicName: string | undefined, topics: Topic[]): string {
  if (!topicName) return "No topic selected"

  const { topic: realTopicName, path } = splitTopicPath(topicName)
  const topic = topics.find((t) => t.topic === realTopicName)
  if (!topic) return "No topic selected"

  if (!topic.examples || topic.examples.length === 0) {
    return `Topic ${topic.topic} has no Examples`
  }

  const firstExample = topic.examples[0]?.trim()
  if (!firstExample) return `Topic ${topic.topic} has no Examples`

  if (!path) return firstExample

  const extracted = extractJsonField(firstExample, path)
  return extracted !== undefined ? extracted : `Field "${path}" not found in ${topic.topic}`
}

// A bar, a gauge or a chip may read a combined topic - a scaled topic's
// number (device contract §2.11) - as `combined:<name>`, which a device reads
// through the same door as a topic (ProjectLoader::getTopicValue). Its value
// is the scope's, from the same examples or arrived values; none yet reads
// as "", as a device draws it.
export const COMBINED_BINDING = "combined:"

export function withCombinedBindings(get: (topicName: string | undefined) => string, scope: PlaceholderScope): (topicName: string | undefined) => string {
  return (topicName) => (topicName?.startsWith(COMBINED_BINDING) ? (scope.combined?.(topicName.slice(COMBINED_BINDING.length)) ?? "") : get(topicName))
}

// The live preview's counterpart of getPreviewValueFromTopic: what the
// broker last delivered on the topic, and "" - no value - until something
// has (docs/2026-09-15-live-data.md, decisions 5 and 6). No placeholders and
// no examples, because the device has neither: this answers exactly what
// ProjectLoader::getTopicValue answers on a panel subscribed to the same
// broker, including a "#path" into a JSON payload.
export function getLiveValueFromTopic(topicName: string | undefined, liveValues: Record<string, string>): string {
  if (!topicName) return ""
  const { topic, path } = splitTopicPath(topicName)
  const raw = liveValues[topic] ?? ""
  if (!path) return raw
  return extractJsonField(raw, path) ?? ""
}

// The scope placeholders in texts are resolved in, in the
// designer (docs/2026-09-25-text-placeholders.md). Unlike the two functions
// above it answers `undefined` for a value that is not there - no example in
// the editor, nothing delivered yet in the live preview - because that is the
// one case `??` stands in for, and "" is a value that did arrive.
export function placeholderScope(options: {
  topics: Topic[]
  liveValues?: Record<string, string> | null
  projectName?: string
  // The screen drawn, for an object not merged with it yet (lib/screen-fields.ts).
  screenName?: string
  device?: { model?: string; id?: string }
  separators: Separators
  // Computed from the same values (lib/combined-topics.ts).
  combinedTopics?: CombinedTopic[]
  // An open live value editor's test value, for its source - and so for
  // every combined topic that reads it (lib/live-value-test.ts).
  test?: LiveValueTest | null
}): PlaceholderScope {
  const { topics, liveValues, projectName, screenName, device, separators, combinedTopics, test } = options
  const topicValue = (topicName: string): string | undefined => {
    if (isTested(test ?? null, { namespace: "topic", path: topicName })) return test!.value
    return arrivedValue(topicName)
  }
  const arrivedValue = (topicName: string): string | undefined => {
    const { topic, path } = splitTopicPath(topicName)
    let raw: string | undefined
    if (liveValues) {
      raw = topic in liveValues ? liveValues[topic] : undefined
    } else {
      raw = topics.find((t) => t.topic === topic)?.examples?.[0]
    }
    if (raw === undefined || !path) return raw
    return extractJsonField(raw, path)
  }
  let combined: Map<string, string | undefined> | undefined
  const combinedValue = (name: string): string | undefined => {
    if (isTested(test ?? null, { namespace: "combined", path: name })) return test!.value
    combined ??= computeCombined(combinedTopics ?? [], topicValue)
    return combined.get(name)
  }
  return {
    separators,
    combined: combinedValue,
    lookup: (reference) => {
      if (reference.namespace === "topic") return topicValue(reference.path)
      if (reference.namespace === "device") return reference.path === "model" ? device?.model : device?.id
      if (reference.namespace === "screen") return reference.path === "name" ? screenName : undefined
      return reference.path === "name" ? projectName : undefined
    },
  }
}

// The texts of an object that may carry placeholders: a text's text
// (docs/2026-09-25-text-placeholders.md, "Where placeholders apply"). A
// level's label was the other one until Bar and Slider lost their name
// (2026-09-29).
export function placeholderTexts(obj: ScreenObject): string[] {
  const texts: string[] = []
  if (obj.type === "text" && typeof obj.properties?.text === "string") texts.push(obj.properties.text)
  return texts
}

// Every topic an object's text reads: through its placeholders and its live
// values, with any "#path".
export function objectReferencedTopics(obj: ScreenObject): string[] {
  const topics: string[] = []
  for (const text of placeholderTexts(obj)) for (const topic of referencedTopics(text)) if (!topics.includes(topic)) topics.push(topic)
  for (const liveValue of liveValuesOf(obj)) {
    if (liveValue.source.namespace === "topic" && liveValue.source.path && !topics.includes(liveValue.source.path)) topics.push(liveValue.source.path)
  }
  // An energy diagram's nodes read their watts and charge, and their lines
  // are live texts (device contract 2.8).
  if (obj.type === "energy-diagram" && Array.isArray(obj.properties?.nodes)) {
    for (const node of obj.properties.nodes as { topic?: string; chargeTopic?: string; lines?: { text: string; liveValues?: unknown[] }[] }[]) {
      for (const topic of [node.topic, node.chargeTopic]) if (topic && !topics.includes(topic)) topics.push(topic)
      for (const line of node.lines ?? []) {
        const asText = { id: "", type: "text", x: 0, y: 0, width: 0, height: 0, zIndex: 0, properties: { text: line.text, liveValues: line.liveValues } } as ScreenObject
        for (const topic of objectReferencedTopics(asText)) if (!topics.includes(topic)) topics.push(topic)
      }
    }
  }
  return topics
}

// Whether anything on any screen needs a device that resolves placeholders
// itself: a topic: or device: reference. project: and screen: fields are
// written in at export and need nothing of the device.
export function projectUsesLivePlaceholders(project: { screens?: { objects: ScreenObject[] }[] }): boolean {
  const walk = (objects: ScreenObject[]): boolean =>
    objects.some(
      (obj) =>
        placeholderTexts(obj).some((text) =>
          parse(text).some((segment) => segment.kind === "placeholder" && segment.reference.namespace !== "project" && segment.reference.namespace !== "screen"),
        ) ||
        liveValuesOf(obj).some((liveValue) => liveValue.source.namespace !== "project" && liveValue.source.namespace !== "screen") ||
        walk(obj.children ?? []),
    )
  return (project.screens ?? []).some((screen) => walk(screen.objects ?? []))
}

// Every topic a live preview has to hear: the project's declared topics and
// every binding on every screen - nested objects and an arc's setpoint
// included - as bare topics, without their "#path". A binding missing from
// project.topics still shows on a device subscribed to it, so it is not
// left out here either.
export function projectSubscriptionTopics(project: { topics?: Topic[]; screens?: { objects: ScreenObject[] }[] }): string[] {
  const set = new Set<string>()
  for (const t of project.topics ?? []) if (t.topic) set.add(t.topic)
  const walk = (objects: ScreenObject[]) => {
    for (const obj of objects) {
      for (const binding of [obj.properties?.topic, obj.properties?.setpointTopic]) {
        // A combined topic is the display's own; what it reads is subscribed
        // as its own (previewHeardTopics, exportedTopics).
        if (typeof binding === "string" && binding && !binding.startsWith(COMBINED_BINDING)) set.add(splitTopicPath(binding).topic)
      }
      // And every topic a placeholder in its text or label names
      // (docs/2026-09-25-text-placeholders.md).
      for (const topic of objectReferencedTopics(obj)) set.add(splitTopicPath(topic).topic)
      if (obj.children?.length) walk(obj.children)
    }
  }
  for (const screen of project.screens ?? []) walk(screen.objects ?? [])
  // A local topic is the display's own and never subscribed
  // (docs/2026-10-13-local-topics.md, decision 4).
  return [...set].filter((topic) => !isLocalTopic(project.topics, topic))
}

// The topics a live preview redraws for at once (#58, docs/2026-10-09-
// preview-performance.md): what the screens on view read - the screen, its
// master, a popup and the screen under it - plus every topic a combined topic
// reads and every screen's live icon, which the navigator may show. Any other
// value is taken in a little later and without a redraw of its own: a
// large project's values for screens out of view were most of what kept a
// slow browser busy. Missing a reader here makes a value late, never wrong.
export function previewHeardTopics(
  onView: readonly ({ objects: ScreenObject[] } | null | undefined)[],
  allScreens: readonly { iconLive?: LiveValue }[],
  combinedTopics: readonly CombinedTopic[] | undefined,
): Set<string> {
  const screens = onView.filter((s): s is { objects: ScreenObject[] } => !!s)
  const set = new Set(projectSubscriptionTopics({ screens }))
  for (const ct of combinedTopics ?? []) {
    for (const s of combinedSources(ct)) if (s.namespace === "topic" && s.path) set.add(splitTopicPath(s.path).topic)
  }
  for (const screen of allScreens) {
    if (screen.iconLive?.source.namespace === "topic" && screen.iconLive.source.path) set.add(splitTopicPath(screen.iconLive.source.path).topic)
  }
  return set
}

// The topics an export declares: the project's own, and every topic a text's
// placeholder names that the project lacks, added the way the editor adds one
// when a text field is left. A device keeps values only for declared topics
// (the firmware's ProjectLoader::setTopicValue), so a reference the editor
// never declared - a text pasted, imported or written before 2026-09-25 -
// would stay empty there for good.
//
// A device topic goes out as a local one too (device contract
// §2.18): firmware that does not know `device` then neither subscribes
// it nor has a value for it, and what reads it stays empty. One the device
// could supply and the project has not switched on is not declared at all,
// for the same end.
export function exportedTopics(project: {
  topics?: Topic[]
  screens?: { objects: ScreenObject[]; iconLive?: LiveValue }[]
  settings?: { deviceTopics?: DeviceTopic[] }
}): Topic[] {
  const own = (topic: Topic): Topic => (topic.device ? { ...topic, local: true } : topic)
  const topics = (project.topics ?? []).map(own)
  const walk = (objects: ScreenObject[]) => {
    for (const obj of objects) {
      for (const reference of objectReferencedTopics(obj)) {
        const topic = splitTopicPath(reference).topic
        if (topic && !topics.some((t) => t.topic === topic) && !suppliedBy(project.settings?.deviceTopics, topic)) {
          topics.push({ id: `topic_ref_${topics.length}`, topic, type: "text", examples: [] })
        }
      }
      if (obj.children?.length) walk(obj.children)
    }
  }
  for (const screen of project.screens ?? []) {
    walk(screen.objects ?? [])
    // A live screen icon reads a topic too (docs/2026-10-08-navigator.md).
    if (screen.iconLive) walk([{ id: "screen-icon", type: "icon", x: 0, y: 0, width: 0, height: 0, zIndex: 0, properties: { liveValues: [screen.iconLive] } } as ScreenObject])
  }
  return topics
}

// Arduino's String::toFloat() returns 0.0 for a string with no parseable
// leading number, NOT NaN like JS's Number.parseFloat() - "TEMP" toFloat()s
// to 0.0f on the device, but Number.parseFloat("TEMP") is NaN, and any
// comparison against NaN is always false. Matching Arduino's fallback here
// is what keeps a numeric-operator panel condition evaluating identically
// on both sides, the same reasoning behind every other pixel-parity fix
// this session.
function arduinoToFloat(value: string): number {
  const n = Number.parseFloat(value)
  return Number.isNaN(n) ? 0 : n
}

// Mirrors ScreenRenderer::evaluateCondition() exactly (currently used
// firmware-side for MQTTIconField's ValueIconPair, generalized here for
// panel/tab-control use): "==" / "!=" compare as trimmed strings (so an
// enum-style mode like "TEMP" works), the four numeric operators parse both
// sides with arduinoToFloat().
export function evaluateCondition(actualValue: string, operator: string, comparisonValue: string): boolean {
  if (operator === "==") return actualValue.trim() === comparisonValue.trim()
  if (operator === "!=") return actualValue.trim() !== comparisonValue.trim()

  const a = arduinoToFloat(actualValue)
  const b = arduinoToFloat(comparisonValue)
  switch (operator) {
    case ">":
      return a > b
    case ">=":
      return a >= b
    case "<":
      return a < b
    case "<=":
      return a <= b
    default:
      return false
  }
}

// No value yet - nothing arrived on the topic - is the empty string, on the
// device (ProjectLoader starts every topic empty) and in the designer's live
// preview. Each type then draws nothing of its value (docs/2026-09-15-live-data.md,
// decision 6); what that means per type is tabled in device-contract.md §4
// "No value until one arrives", and e2e/empty-values.spec.ts holds this side
// to it. The editor never sees
// it: there getPreviewValueFromTopic() answers with the first example, or a
// placeholder when there is none.
export function hasNoValue(value: string | undefined): boolean {
  return value === undefined || value.trim() === ""
}

// Walks a tab-control's panel children in order, returns the first whose
// condition matches the tab-control's own topic value - undefined if none
// match (renders nothing, the same "no match = draw nothing" behavior
// MQTTIconField already has via getIconPathForValue()).
//
// Without a value the first panel in drawing order is shown, so a screen
// built from tabs can still be navigated before anything has arrived - and
// no panel's condition gets to match an empty string by accident ("< 5"
// would, since an empty value reads as 0).
export function getActivePanel(
  tabControl: ScreenObject,
  getPreviewValueFromTopic: (topicName: string | undefined) => string,
): ScreenObject | undefined {
  const topicValue = getPreviewValueFromTopic(tabControl.properties.topic)
  if (tabControl.properties.topic && hasNoValue(topicValue)) return sortChildrenByZIndex(tabControl.children ?? [])[0]
  return (tabControl.children ?? []).find((panel) =>
    evaluateCondition(topicValue, panel.properties.comparisonOperator || "==", panel.properties.comparisonValue ?? ""),
  )
}

export interface RenderScreenObjectsOptions {
  fonts: ProjectFont[]
  projectAssets: ProjectAsset[]
  topics: Topic[]
  colorDepth?: string
  bdfFontCache: Map<string, BDFFont>
  iconImageCache: Map<string, HTMLImageElement>
  getPreviewValueFromTopic: (topicName: string | undefined) => string
  /**
   * What a finger asked a control to become, where anything is outstanding: a
   * level's marker, a switch's ring (docs/2026-09-17-settable-level.md,
   * decision 6c). Absent means nothing is.
   */
  getAskedValueFromTopic?: (topicName: string | undefined) => string
  /** Placeholders in texts and level labels (placeholderScope above). */
  placeholders?: PlaceholderScope
  requestRedraw: () => void
  // What an arc-level's anti-aliased edges mix into when its own background
  // is transparent, which is the usual case for a ring. See
  // render-arc-level.ts for why this is a declared colour rather than
  // whatever happens to be on the canvas.
  screenBackgroundColor?: string
  /** A chart's screen range, its history and what it says instead (render-chart.ts). */
  chart?: Omit<ChartRenderOptions, "colorDepth" | "fontSize">
  /**
   * The broker's history topics and the clock a chart reads them at, as a
   * board holds them (test-render, for the HIL to hold a board's chart to):
   * each chart worked out from them as the Live preview does.
   */
  chartLive?: { live: Record<string, string>; now: number; range?: TimeRange }

  // Set when drawing a tab-control panel's children rather than the screen's
  // own top-level objects.
  //
  // It matters for exactly one thing today, and only for icons: the export
  // flattens the STATIC top-level objects into the screen background and
  // bakes everything else as its own bitmap (asset-export.ts's
  // flattenedIds). A top-level icon therefore reaches the device through the
  // background, drawn in place on the screen's grid, while a nested one
  // reaches it as a separate bitmap rasterised at the origin on its own
  // grid. The preview has to take whichever route the pixels really take, or
  // it shows an anti-aliased edge the device cannot produce.
  nested?: boolean

  // What a navigator lists (docs/2026-10-08-navigator.md): the project's
  // screens, the one whose entry is highlighted, and how far it is
  // scrolled - absent, as far as shows the highlighted entry. Without it a
  // navigator draws its ground only.
  navigator?: NavigatorContext

  // Where an energy diagram's motion stands; absent, still at phase 0.
  energyMotion?: EnergyMotion

  /**
   * A Clock's date language and the time it shows (docs/2026-12-06-clock.md):
   * local seconds, null for «no time»; absent, the browser's or the tests'
   * fixed time (lib/clock.ts designerClockNow).
   */
  clock?: { dateLanguage?: string; now?: number | null }
}

export interface NavigatorContext {
  screens: readonly (EntryScreen & { isMaster?: boolean; screenType?: "popup"; hidden?: boolean })[]
  activeScreenId?: string
  scroll?: number
  /**
   * The marker on its way along the strip (#59): `offset` px from entry
   * `from`'s place. Every entry is drawn normal, and inside the marker - cut
   * to its corners row by row, as a device cuts it - active on its colour.
   */
  marker?: { from: number; offset: number }
}

/**
 * A navigator: its ground over the strip, and each entry's objects
 * (lib/navigator-entries.ts) at the entry's place, clipped to the strip -
 * the last visible entry cut off where they do not all fit - and over them
 * the divider towards the screen.
 */
export function renderNavigator(ctx: CanvasRenderingContext2D, obj: ScreenObject, options: RenderScreenObjectsOptions): void {
  const strip = { x: obj.x, y: obj.y, width: obj.width, height: obj.height }
  ctx.save()
  ctx.beginPath()
  ctx.rect(strip.x, strip.y, strip.width, strip.height)
  ctx.clip()
  ctx.fillStyle = obj.properties.backgroundColor ?? "#ffffff"
  ctx.fillRect(strip.x, strip.y, strip.width, strip.height)
  const context = options.navigator
  if (context) {
    // The main row, or on a screen docked off it the single «←».
    const screens = navigatorEntries(context.screens as any[], context.activeScreenId)
    const entryOptions = { ...options, projectAssets: [...(options.projectAssets ?? []), ...BACK_ARROW_ASSETS] }
    const { layout, themeSwitch } = barLayout(obj.properties.edge ?? "left", obj.properties.shows ?? "iconsAndText", strip, screens.length, themeSwitchAt(obj))
    const active = screens.findIndex((s) => s.id === context.activeScreenId)
    const scroll = context.scroll !== undefined ? clampScroll(layout, context.scroll) : scrollToShow(layout, Math.max(0, active), 0)
    const look = entryLook(obj, options.fonts)
    const entries = layout.strip
    const withIcons = themeSwitch ? { ...options, projectAssets: [...(options.projectAssets ?? []), ...THEME_SWITCH_ASSETS] } : options
    // The entries scroll within their part; the switch stands still beside it.
    ctx.save()
    ctx.beginPath()
    ctx.rect(entries.x, entries.y, entries.width, entries.height)
    ctx.clip()
    const marker = context.marker && context.marker.from >= 0 && context.marker.from < screens.length ? context.marker : undefined
    const drawEntries = (lit: (i: number) => boolean) =>
      screens.forEach((screen, i) => {
        const rect = entryRect(layout, i, scroll)
        if (rect.x >= entries.x + entries.width || rect.y >= entries.y + entries.height || rect.x + rect.width <= entries.x || rect.y + rect.height <= entries.y) return
        ctx.save()
        ctx.translate(rect.x, rect.y)
        renderScreenObjects(ctx, navigatorEntryObjects(screen, rect.width, rect.height, look, lit(i)), { ...entryOptions, nested: true, navigator: undefined })
        ctx.restore()
      })
    drawEntries(marker ? () => false : (i) => i === active)
    if (marker) {
      const r = entryRect(layout, 0, 0)
      const box = markerBox("marker", r.width, r.height, look)
      const at = markerRect(layout, marker.from, marker.offset, scroll, box)
      const radius = box.properties.cornerRadius ?? 0
      ctx.save()
      ctx.beginPath()
      for (let row = 0; row < at.height; row++) {
        const inset = cornerInset(radius, at.width, at.height, row)
        ctx.rect(at.x + inset, at.y + row, at.width - 2 * inset, 1)
      }
      ctx.clip()
      // The marker's colour under every entry, and each in its active look.
      renderScreenObjects(ctx, [{ ...box, x: entries.x, y: entries.y, width: entries.width, height: entries.height, properties: { ...box.properties, cornerRadius: 0 } }], { ...entryOptions, nested: true, navigator: undefined })
      drawEntries(() => true)
      ctx.restore()
    }
    ctx.restore()
    if (themeSwitch) {
      ctx.save()
      ctx.translate(themeSwitch.x, themeSwitch.y)
      // On the strip's ground, which its colours follow - as a device and
      // the bake (lib/asset-export.ts) take it.
      renderScreenObjects(ctx, themeSwitchObjects(themeSwitch.width, themeSwitch.height, look), {
        ...withIcons,
        nested: true,
        navigator: undefined,
        screenBackgroundColor: obj.properties.backgroundColor ?? "#ffffff",
      })
      ctx.restore()
    }
  }
  if (obj.properties.borderColor && obj.properties.borderColor !== "transparent") {
    const line = dividerRect(obj.properties.edge ?? "left", strip)
    // In the device's colours, as the export hands them over: on grey
    // e-paper the line came out orange beside the board's grey (2026-10-10).
    // The ground is left as it was: the entries' icons are baked against it
    // unquantized, and their edges matched the board's only so.
    ctx.fillStyle = applyColorDepth(obj.properties.borderColor, options.colorDepth)
    ctx.fillRect(line.x, line.y, line.width, line.height)
  }
  ctx.restore()
}

// Sorts by zIndex itself (frontmost last) - matches firmware's
// ScreenRenderer, which sorts every sibling list (top-level and nested) the
// same way, so callers no longer need to pre-sort. Recurses into
// "switcher" children: only the one panel whose condition matches the
// control's own topic value is rendered (ctx.translate()'d to the
// tab-control's origin, since panel children carry coordinates relative to
// it, not absolute screen coordinates), everything else in that subtree is
// skipped entirely. A tab-control/panel never draws anything of its own -
// pure layout/condition scaffolding around ordinary leaf objects.
export function renderScreenObjects(ctx: CanvasRenderingContext2D, objects: ScreenObject[], options: RenderScreenObjectsOptions): void {
  const { fonts, projectAssets, topics, colorDepth, bdfFontCache, iconImageCache, getPreviewValueFromTopic, getAskedValueFromTopic, placeholders, requestRedraw, screenBackgroundColor } = options

  for (const obj of sortChildrenByZIndex(objects)) {
    // Clipped by the free area it came from, as exported (`clip`, device
    // contract 2.1): the shapes in the space it stands in. A project still in
    // the designer's own form clips at the area instead (below).
    const clips = clipsOf(obj)
    if (clips.length > 0) {
      ctx.save()
      for (const shape of clips) clipCanvasTo(ctx, shape)
    }
    switch (obj.type) {
      case "switcher": {
        const activePanel = getActivePanel(obj, getPreviewValueFromTopic)
        if (!activePanel) break
        ctx.save()
        ctx.translate(obj.x, obj.y)
        // A panel still in the designer's own form with a look
        // (docs/2026-11-16-areas.md): its box below what it holds, clipped to
        // its shape. Exported, the box is one of its objects already.
        const panelBox = panelBackground(activePanel)
        if (panelBox) renderScreenObjects(ctx, [panelBox], { ...options, nested: true })
        const panelShape = panelClip(activePanel)
        if (panelShape) clipCanvasTo(ctx, panelShape)
        renderScreenObjects(ctx, (activePanel.children ?? []).filter((child) => !child.properties?.dockedOut), { ...options, nested: true })
        ctx.restore()
        break
      }

      case "panel":
        // Only ever meaningful as a tab-control's direct child, handled
        // above - a stray top-level "panel" (malformed data) draws nothing.
        break

      case "group":
      // Layout containers (lib/layout.ts) are drawn as a group is: nothing of
      // their own, their children where the layout put them, relative to them.
      case "free":
      case "table":
        // The designer's own container (lib/object-groups.ts): nothing of
        // its own, its children relative to it. `nested` is passed on
        // unchanged - an export dissolves the group, so its children take
        // the route their parent's objects take, not a panel child's.
        // A free area's background first, as the export draws it.
        if (obj.type === "free") {
          const background = freeBackground(obj)
          if (background) renderScreenObjects(ctx, [background], options)
        }
        ctx.save()
        // Clipped to its shape inside its edge (docs/2026-11-03-card-clip.md),
        // in the space it stands in; nested areas clip by both.
        if (clipsContents(obj)) clipCanvasTo(ctx, areaShape(obj))
        ctx.translate(obj.x, obj.y)
        // What docking left no room for is not exported (lib/dock.ts).
        renderScreenObjects(ctx, (obj.children ?? []).filter((child) => !child.properties?.dockedOut), options)
        ctx.restore()
        break

      case "box":
        renderBox({ ctx, obj, zoom: 1, colorDepth })
        break

      case "text":
        renderLabel(ctx, obj, fonts, false, 1, bdfFontCache, placeholders, colorDepth)
        break

      case "line":
        renderLine({ ctx, obj, zoom: 1, colorDepth })
        break

      case "live-line":
        renderMqttDataLine({ ctx, obj, zoom: 1, colorDepth, topics, getPreviewValueFromTopic })
        break

      case "navigator":
        renderNavigator(ctx, obj, options)
        break

      case "energy-diagram":
        renderEnergyDiagram(ctx, obj, options, options.energyMotion)
        break

      case "chart":
        // A thumbnail or test-render without history of its own: the examples' curve.
        renderChart(
          ctx,
          obj,
          {
            ...(options.chart ??
              chartPreview(obj.properties, options.chartLive ? { topics, live: options.chartLive.live, now: options.chartLive.now, range: options.chartLive.range, invent: false } : { topics })),
            colorDepth,
            fontSize: chartFontSize(obj, fonts),
            dateFontSize: chartDateFontSize(obj, fonts),
          },
          options,
        )
        break

      case "icon":
        // A live icon shows the icon its live value gives (lib/object-text.ts).
        renderIcon({ ctx, obj: iconAsDrawn(obj, placeholders), projectAssets, iconImageCache, requestRedraw, nested: options.nested })
        break

      case "gauge":

      case "dial":
        renderArcLevel({
          ctx,
          obj,
          fonts,
          topics,
          zoom: 1,
          bdfFontCache,
          getPreviewValueFromTopic,
          getAskedValueFromTopic,
          colorDepth,
          screenBackgroundColor,
          requestRedraw,
        })
        break

      case "bar":

      case "slider":
        renderLevelIndicator({
          ctx,
          obj,
          fonts,
          topics,
          zoom: 1,
          bdfFontCache,
          getPreviewValueFromTopic,
          getAskedValueFromTopic,
          colorDepth,
          // What the bar sits on, and so half of its track's colour
          // (levelTrackLook). Missing here until 2026-09-19, which mixed every
          // reference render's track with white whatever the screen was.
          screenBackgroundColor,
          requestRedraw,
        })
        break

      case "button":
        renderSoftwareButton({
          ctx,
          obj,
          fonts,
          projectAssets,
          isSelected: false,
          zoom: 1,
          iconImageCache,
          bdfFontCache,
          requestRedraw,
          colorDepth,
          screenBackgroundColor,
        })
        break

      case "text-field":
        renderTextField({ ctx, obj, fonts, bdfFontCache, getPreviewValueFromTopic, getAskedValueFromTopic, colorDepth, requestRedraw })
        break

      case "time-field":
        renderTimeField({ ctx, obj, fonts, bdfFontCache, getPreviewValueFromTopic, getAskedValueFromTopic, colorDepth, requestRedraw })
        break

      case "camera":
        renderCamera(ctx, obj)
        break

      case "clock":
        renderClock({ ctx, obj, colorDepth, screenBackgroundColor, dateLanguage: options.clock?.dateLanguage, now: options.clock?.now, requestRedraw, fonts, bdfFontCache })
        break

      case "toggle-button":
        renderToggleButton({
          ctx,
          obj,
          fonts,
          projectAssets,
          iconImageCache,
          bdfFontCache,
          getPreviewValueFromTopic,
          getAskedValueFromTopic,
          requestRedraw,
          colorDepth,
          screenBackgroundColor,
        })
        break

      case "switch":

      case "button-group":
        renderSwitch({
          ctx,
          obj,
          screenBackgroundColor,
          fonts,
          projectAssets,
          isSelected: false,
          zoom: 1,
          iconImageCache,
          bdfFontCache,
          getPreviewValueFromTopic,
          getAskedValueFromTopic,
          requestRedraw,
          colorDepth,
        })
        break
    }
    if (clips.length > 0) ctx.restore()
  }
}
