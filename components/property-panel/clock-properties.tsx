"use client"

/**
 * A Clock (docs/2026-12-06-clock.md): its style and what it shows besides
 * the time. Read only, no topic: the time comes from schaltli/clock on a
 * device and from the browser here.
 */

import type { ScreenObject } from "../project-editor"
import { CLOCK_STYLES, CLOCK_STYLE_LABELS, clockAspect, clockSizeFor, normalizeClock, type ClockProps } from "@/lib/clock"
import { FrameFields, PropertySection, PropertySections, SelectField, ToggleRow, frameSummary } from "./fields"

interface ClockPropertiesProps {
  selectedObject: ScreenObject
  onUpdateObject: (id: string, updates: Partial<ScreenObject>) => void
}

const STYLE_OPTIONS = CLOCK_STYLES.map((s) => ({ value: s, label: CLOCK_STYLE_LABELS[s] }))

export function ClockProperties({ selectedObject, onUpdateObject }: ClockPropertiesProps) {
  const props = normalizeClock(selectedObject.properties)

  // A change that changes the style's shape takes the new height with it
  // (decision 14): the width stays.
  const update = (patch: Partial<ClockProps>) => {
    const next = { ...props, ...patch }
    onUpdateObject(selectedObject.id, {
      properties: { ...selectedObject.properties, ...patch },
      ...clockSizeFor(next, selectedObject.width, selectedObject.height),
    })
  }

  const updatePosition = (key: "x" | "y" | "width" | "height", value: number) => {
    if (key === "x" || key === "y") {
      onUpdateObject(selectedObject.id, { [key]: value })
      return
    }
    const aspect = clockAspect(props)
    if (aspect === null) {
      onUpdateObject(selectedObject.id, { [key]: value })
      return
    }
    const width = key === "width" ? value : Math.round(value * aspect)
    onUpdateObject(selectedObject.id, { width, height: Math.max(1, Math.round(width / aspect)) })
  }

  return (
    <PropertySections>
      <PropertySection title="Content">
        <SelectField id="clockStyle" label="Style" value={props.style} options={STYLE_OPTIONS} onChange={(value) => update({ style: value as ClockProps["style"] })} />
        <ToggleRow label="Date" checked={props.showDate} onChange={(showDate) => update({ showDate })} text="Show the date" />
        <ToggleRow
          label="Seconds"
          checked={props.showSeconds}
          onChange={(showSeconds) => update({ showSeconds })}
          text="Show the seconds"
          hint="An e-paper display shows minutes only."
        />
      </PropertySection>

      <PropertySection
        title="Frame"
        defaultCollapsed
        summary={frameSummary(selectedObject.x, selectedObject.y, selectedObject.width, selectedObject.height)}
      >
        <FrameFields x={selectedObject.x} y={selectedObject.y} width={selectedObject.width} height={selectedObject.height} onChange={updatePosition} />
      </PropertySection>
    </PropertySections>
  )
}
