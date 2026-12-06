"use client"

/**
 * A Clock (docs/2026-12-06-clock.md): its style and what it shows besides
 * the time. Read only, no topic: the time comes from schaltli/clock on a
 * device and from the browser here.
 */

import type { ProjectFont, ScreenObject } from "../project-editor"
import { CLOCK_STYLES, CLOCK_STYLE_LABELS, clockAspect, clockSizeFor, normalizeClock, type ClockProps } from "@/lib/clock"
import { textLineHeight } from "@/lib/font-utils"
import { clockTextLines } from "@/lib/clock"
import { ColorField, FontField, FrameFields, PropertySection, PropertySections, SelectField, ToggleRow, frameSummary } from "./fields"

interface ClockPropertiesProps {
  selectedObject: ScreenObject
  onUpdateObject: (id: string, updates: Partial<ScreenObject>) => void
  /** Style Text is set in the project's fonts. */
  fonts?: ProjectFont[]
  colorDepth?: "1bit" | "4bit" | "24bit"
  onManageFonts?: () => void
}

const DATE_FORMATS = [
  { value: "short", label: "Short (06.12.)" },
  { value: "medium", label: "Medium (So 6. Dez)" },
  { value: "long", label: "Long (Sonntag, 6. Dezember)" },
]
const DATE_POSITIONS = [
  { value: "before", label: "Before the time" },
  { value: "after", label: "After the time" },
  { value: "below", label: "Below the time" },
]
const ALIGN = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
]

const STYLE_OPTIONS = CLOCK_STYLES.map((s) => ({ value: s, label: CLOCK_STYLE_LABELS[s] }))

export function ClockProperties({ selectedObject, onUpdateObject, fonts = [], colorDepth, onManageFonts }: ClockPropertiesProps) {
  const props = normalizeClock(selectedObject.properties)
  const isText = props.style === "text"
  // Style Text is as tall as its lines: one, or two with the date below.
  const textHeight = (next: typeof props, fontId: unknown, fontSize?: number) =>
    clockTextLines(next).length * textLineHeight(fonts, fontId, fontSize)

  // A change that changes the style's shape takes the new height with it
  // (decision 14): the width stays.
  const update = (patch: Partial<ClockProps>) => {
    const next = { ...props, ...patch }
    const size = clockSizeFor(next, selectedObject.width, selectedObject.height)
    if (next.style === "text") size.height = textHeight(next, selectedObject.properties.fontId, selectedObject.properties.fontSize)
    onUpdateObject(selectedObject.id, {
      properties: { ...selectedObject.properties, ...patch },
      ...size,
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
        {props.style === "flip" && (
          <ToggleRow
            label="Animation"
            checked={props.animation}
            onChange={(animation) => update({ animation })}
            text="Cards flip on a change"
            hint="Off: the cards switch at once, for a calm night screen."
          />
        )}
        {isText && props.showDate && (
          <>
            <SelectField id="clockDateFormat" label="Date format" value={props.dateFormat} options={DATE_FORMATS} onChange={(value) => update({ dateFormat: value as ClockProps["dateFormat"] })} />
            <SelectField id="clockDatePosition" label="Date position" value={props.datePosition} options={DATE_POSITIONS} onChange={(value) => update({ datePosition: value as ClockProps["datePosition"] })} />
          </>
        )}
      </PropertySection>

      {isText && (
        <PropertySection title="Text">
          <FontField
            value={selectedObject.properties.fontId}
            fonts={fonts}
            onManageFonts={onManageFonts}
            onChange={(value) => {
              const f = fonts.find((fn) => fn.id === value)
              const fontSize = f?.size || selectedObject.properties.fontSize || 16
              onUpdateObject(selectedObject.id, {
                height: textHeight(props, value, fontSize),
                properties: { ...selectedObject.properties, fontId: value, fontSize },
              })
            }}
          />
          <SelectField
            id="textAlign"
            label="Align"
            value={selectedObject.properties.textAlign || "left"}
            options={ALIGN}
            onChange={(value) => onUpdateObject(selectedObject.id, { properties: { ...selectedObject.properties, textAlign: value } })}
          />
          <ColorField
            label="Text"
            value={selectedObject.properties.color || "text"}
            onChange={(value) => onUpdateObject(selectedObject.id, { properties: { ...selectedObject.properties, color: value } })}
            colorDepth={colorDepth ?? "24bit"}
            allowTransparent={false}
          />
        </PropertySection>
      )}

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
