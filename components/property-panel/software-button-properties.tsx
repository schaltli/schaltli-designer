"use client"

/**
 * A button: something to press, and what happens when you do.
 *
 * Round 5 of the rebuild (docs/2026-09-20-property-panel.md), and the first
 * panel whose second position is Action rather than Data. It is the same
 * position all the same: what the object is wired to. A button is wired to a
 * thing that happens instead of to a value that arrives, and the rows the
 * action needs appear under it - a screen to go to, an id the device knows,
 * or a topic and a message.
 *
 * What is not here is deliberate. Material 3's three common buttons come out
 * of one colour: the tonal tint, the label's white-or-black and the pressed
 * state all follow from it and from the screen behind the button, so there
 * is no background, border, text or icon colour, no border width and no
 * corner radius to set (docs/2026-09-19-button-look.md).
 */

import { buttonStyleOf } from "@/components/canvas/renderers/render-software-button"
import { RANGE_ACTION_OPTIONS, RangeActionFields, projectHasCharts, rangeActionOf } from "./range-action-fields"
import { describeDeviceAction } from "@/lib/device-actions"
import type { TextScale } from "@/lib/size-scale"
import type { ScreenObject, ProjectAsset, ProjectFont, HardwareButtonAction } from "../project-editor"
import { isMainScreen, isPopup } from "@/lib/popup"
import {
  ColorField,
  FieldNote,
  FontField,
  TextStyleField,
  FrameFields,
  IconField,
  PropertySection,
  PropertySections,
  ToggleRow,
  SizeStepField,
  SelectField,
  TextField,
  frameSummary,
} from "./fields"

const STYLES = [
  { value: "filled", label: "Filled" },
  { value: "tonal", label: "Tonal" },
  { value: "outlined", label: "Outlined" },
  { value: "text", label: "Text" },
] as const

interface SoftwareButtonPropertiesProps {
  selectedObject: ScreenObject
  onUpdateObject: (id: string, updates: Partial<ScreenObject>) => void
  projectAssets: ProjectAsset[]
  fonts: ProjectFont[]
  /** The device's scale, when it gives one: the value is then set in a style. */
  textScale?: TextScale
  colorDepth: "1bit" | "4bit" | "24bit"
  onOpenIconSelector?: () => void
  onManageFonts?: () => void
  // Action ids the loaded device declared in its DDF - see
  // lib/device-actions.ts. Empty/undefined hides the "Device action" option
  // entirely, since there would be nothing to pick.
  deviceActions?: string[]
  // The screen the button is on is a popup: it may close it.
  onPopup?: boolean
  // The screen the button is on, so it is not offered as a popup to open.
  currentScreenId?: string
  // What «Only when» and «Then clear» offer (lib/button-values.ts): the
  // project's combined topics, and its local topics.
  combinedTopicNames?: string[]
  localTopics?: string[]
  allScreens?: Array<{
    id: string
    name: string
    objects: Array<{
      properties: Record<string, any>
    }>
    backgroundColor?: string
    gridColor?: string
    isMaster?: boolean
    screenType?: "popup"
  }>
}

export function SoftwareButtonProperties({
  selectedObject,
  onUpdateObject,
  projectAssets,
  fonts,
  textScale,
  colorDepth,
  onOpenIconSelector,
  onManageFonts,
  allScreens,
  deviceActions = [],
  onPopup = false,
  currentScreenId,
  combinedTopicNames = [],
  localTopics = [],
}: SoftwareButtonPropertiesProps) {
  const updateProperty = (key: string, value: any) => {
    onUpdateObject(selectedObject.id, {
      properties: {
        ...selectedObject.properties,
        [key]: value,
      },
    })
  }

  const updatePosition = (key: "x" | "y" | "width" | "height", value: number) => {
    onUpdateObject(selectedObject.id, { [key]: value })
  }

  const action = selectedObject.properties.action as HardwareButtonAction | undefined
  const updateAction = (next: HardwareButtonAction | null) => updateProperty("action", next)

  const ACTIONS = [
    { value: "next-screen", label: "Next screen" },
    { value: "previous-screen", label: "Previous screen" },
    { value: "goto-screen", label: "Go to a screen" },
    { value: "send-mqtt", label: "Send an MQTT message" },
    { value: "open-device-settings", label: "Open device settings" },
    { value: "open-popup", label: "Open a popup" },
    ...(onPopup ? [{ value: "close-popup", label: "Close this popup" }] : []),
    ...(deviceActions.length > 0 ? [{ value: "device-action", label: "Device action" }] : []),
    ...(projectHasCharts(allScreens) ? RANGE_ACTION_OPTIONS : []),
  ]

  const chooseAction = (type: HardwareButtonAction["type"]) => {
    if (type === "goto-screen" || type === "open-popup") {
      updateAction({ type, targetScreenId: action?.targetScreenId || "" })
    } else if (type === "send-mqtt") {
      updateAction({ type, mqttTopic: action?.mqttTopic || "", mqttMessage: action?.mqttMessage || "" })
    } else if (type === "move-range" || type === "set-range") {
      updateAction(rangeActionOf(type))
    } else if (type === "device-action") {
      // The same "never useful unset" default as the hardware-button panel's
      // own device-action branch.
      updateAction({ type, deviceActionId: action?.deviceActionId || deviceActions[0] || "" })
    } else {
      updateAction({ type })
    }
  }

  const screens = (allScreens ?? []).filter(isMainScreen)
  // As the hardware-button panel: any popup but this one, a lost target none.
  const popups = (allScreens ?? []).filter((screen) => isPopup(screen) && screen.id !== currentScreenId)

  return (
    <PropertySections>
      <PropertySection title="Content">
        <TextField
          id="text"
          label="Text"
          value={selectedObject.properties.text}
          onChange={(value) => updateProperty("text", value)}
          placeholder="Button"
          hint="Empty, with an icon: the icon alone."
        />
        <IconField
          label="Icon"
          assetId={selectedObject.properties.iconAssetId}
          projectAssets={projectAssets}
          onSelect={onOpenIconSelector}
          onClear={() => updateProperty("iconAssetId", null)}
        />
      </PropertySection>

      <PropertySection title="Action">
        <SelectField
          id="actionType"
          label="Does"
          value={action?.type || "next-screen"}
          options={ACTIONS}
          onChange={(value) => chooseAction(value as HardwareButtonAction["type"])}
        />

        {action ? <RangeActionFields action={action} idPrefix="button-" onChange={updateAction} /> : null}

        {action?.type === "goto-screen" ? (
          <SelectField
            id="targetScreenId"
            label="Screen"
            value={action.targetScreenId || ""}
            placeholder="Select screen..."
            options={screens.map((screen) => ({ value: screen.id, label: screen.name }))}
            onChange={(value) => updateAction({ ...action, targetScreenId: value })}
          />
        ) : null}

        {action?.type === "open-popup" ? (
          <SelectField
            id="targetPopupId"
            label="Popup"
            value={popups.some((p) => p.id === action.targetScreenId) ? action.targetScreenId : ""}
            placeholder="Select a popup..."
            options={popups.map((screen) => ({ value: screen.id, label: screen.name }))}
            onChange={(value) => updateAction({ ...action, targetScreenId: value })}
          />
        ) : null}

        {action?.type === "device-action" ? (
          /* The device's own declared ids, unknown ones offered raw - see
             describeDeviceAction. */
          <SelectField
            id="deviceActionId"
            label="Device action"
            value={action.deviceActionId || ""}
            options={deviceActions.map((id) => ({ value: id, label: describeDeviceAction(id) }))}
            onChange={(value) => updateAction({ ...action, deviceActionId: value })}
            hint="What the device itself does. The designer only names it; the firmware decides what it means."
          />
        ) : null}

        {action?.type === "send-mqtt" ? (
          <>
            <TextField
              id="mqttTopic"
              label="Topic"
              value={action.mqttTopic}
              onChange={(value) => updateAction({ ...action, mqttTopic: value })}
              placeholder="e.g. home/button/click"
            />
            <TextField
              id="mqttMessage"
              label="Message"
              value={action.mqttMessage}
              onChange={(value) => updateAction({ ...action, mqttMessage: value })}
              placeholder="e.g. ON"
              hint="{topic:…} is replaced by what that topic holds at the press - {topic:local/alarm/code} sends the code typed there. Every other brace stands as written."
            />
            <SelectField
              id="onlyWhen"
              label="Only when"
              value={action.onlyWhen ?? ""}
              options={[{ value: "", label: "Always" }, ...combinedTopicNames.map((name) => ({ value: name, label: name }))]}
              onChange={(value) => updateAction({ ...action, onlyWhen: value || undefined })}
              hint="A combined topic: the press sends nothing unless it is yes - a code that must match, say."
            />
            <SelectField
              id="clears"
              label="Then clear"
              value={action.clears ?? ""}
              options={[{ value: "", label: "Nothing" }, ...localTopics.map((topic) => ({ value: topic, label: topic }))]}
              onChange={(value) => updateAction({ ...action, clears: value || undefined })}
              hint="A local topic set empty after sending, so a code typed for it does not stay."
            />
          </>
        ) : null}

        {action?.type === "open-device-settings" ? (
          <FieldNote>Opens the device's own settings: WiFi, MQTT, display and the test pattern.</FieldNote>
        ) : null}
        {/* docs/2026-11-15-guard.md: a cover pushed up before it acts. */}
        <ToggleRow
          label="Guard"
          checked={selectedObject.properties.guard === true}
          onChange={(guard) => updateProperty("guard", guard || undefined)}
          text="Push a cover up before it acts"
          hint="Against a brushed screen: a finger on it shows a cover, pushed up the button works for 5 s."
        />
      </PropertySection>

      <PropertySection title="Shape">
        <SelectField
          id="buttonStyle"
          label="Style"
          value={buttonStyleOf(selectedObject)}
          options={STYLES}
          onChange={(value) => updateProperty("buttonStyle", value)}
        />
        {/* The size in millimetres where the device gives a scale: S, M or
            L (docs/2026-09-30-size-scale.md). */}
        {textScale ? (
          <SizeStepField
            object={selectedObject}
            pixelsPerMm={textScale.pixelsPerMm}
            fonts={fonts}
            onChange={(updates) => onUpdateObject(selectedObject.id, updates)}
          />
        ) : null}
      </PropertySection>

      <PropertySection title="Text">
        {textScale ? (
          // On a device with a scale the value is set in a style, like text
          // (docs/2026-09-30-size-scale.md).
          <TextStyleField
            textStyle={selectedObject.properties.textStyle}
            textBold={selectedObject.properties.textBold === true}
            fontId={selectedObject.properties.fontId}
            fontSize={selectedObject.properties.fontSize}
            fonts={fonts}
            scale={textScale}
            onChange={(styled) =>
              onUpdateObject(selectedObject.id, { properties: { ...selectedObject.properties, ...styled } })
            }
          />
        ) : (
          <FontField
            value={selectedObject.properties.fontId}
            fonts={fonts}
            onChange={(value) => updateProperty("fontId", value)}
            onManageFonts={onManageFonts}
          />
        )}
      </PropertySection>

      <PropertySection title="Colour">
        <ColorField
          label="Button"
          value={selectedObject.properties.buttonColor || "accent"}
          onChange={(value) => updateProperty("buttonColor", value)}
          colorDepth={colorDepth}
          allowTransparent={false}
          hint="The one colour a button has. The tint, the label's white-or-black and the pressed state are all worked out from it and from the screen behind it."
        />
      </PropertySection>

      <PropertySection
        title="Frame"
        defaultCollapsed
        summary={frameSummary(selectedObject.x, selectedObject.y, selectedObject.width, selectedObject.height)}
      >
        <FrameFields
          x={selectedObject.x}
          y={selectedObject.y}
          width={selectedObject.width}
          height={selectedObject.height}
          onChange={updatePosition}
        />
      </PropertySection>
    </PropertySections>
  )
}
