"use client"
import type { CombinedTopic } from "@/lib/combined-topics"
import { useContext, useEffect, useRef } from "react"
import { DeviceTopicsContext } from "../device-topics-context"
import { missingDeviceTopics, NOT_SUPPLIED, suppliedBy } from "@/lib/device-topics"
import { batteryTopicsRead, SWITCHED_OFF } from "@/lib/device-battery"
import type { TextScale } from "@/lib/size-scale"
import type { Typography } from "@/lib/device-description"
import type { ScreenObject, ProjectAsset, ProjectFont, Topic, HardwareButton, IconSelectorContext, ProjectScreen } from "../project-editor"
import type { Separators } from "@/lib/placeholders"
import { LabelProperties } from "./label-properties"
import { BoxProperties } from "./box-properties"
import { CameraProperties } from "./camera-properties"
import { ClockProperties } from "./clock-properties"
import { NavigatorProperties } from "./navigator-properties"
import { EnergyDiagramProperties } from "./energy-diagram-properties"
import { ChartProperties } from "./chart-properties"
import { LineProperties } from "./line-properties"
import { MqttDataLineProperties } from "./mqtt-data-line-properties"
import { IconProperties } from "./icon-properties"
import { LevelIndicatorProperties } from "./level-indicator-properties"
import { ArcLevelProperties } from "./arc-level-properties"
import { SoftwareButtonProperties } from "./software-button-properties"
import { TextFieldProperties } from "./text-field-properties"
import { TimeFieldProperties } from "./time-field-properties"
import { SwitchProperties } from "./switch-properties"
import { ScreenProperties } from "./screen-properties"
import { MultiSelectionProperties } from "./multi-selection-properties"
import { TabControlProperties } from "./tab-control-properties"
import { PanelProperties } from "./panel-properties"
import { GroupProperties } from "./group-properties"
import { FreePositionProperties, FreeProperties } from "./free-properties"
import { SnapCellProperties, SnapTableProperties } from "./snap-table-properties"
import { ConvertToMenu } from "./convert-to-menu"
import type { ConvertibleType } from "@/lib/convert-object"
import { cellAnchorOf } from "@/lib/anchor"
import { dockedLeast, dockSets, dockStretches } from "@/lib/dock"
import { isSnapTable } from "@/lib/snap-table"
import { TABLE_TYPE } from "@/lib/table"
import { FrameLockContext, SizeSourceContext } from "./fields"
import { sizeSourceOf } from "@/lib/size-source"
import { FALLBACK_SCALE, isContainerType, type LayoutScale } from "@/lib/layout"
import { isArea } from "@/lib/area"
import { isCellArea } from "@/lib/cell-area"
import { isPopup, type ScreenType } from "@/lib/popup"
import { findObjectById, findParentOf } from "@/lib/object-tree"
import { isLevelType, isArcType, isSwitchType, hasSwitchStates, objectTypeLabel } from "@/lib/object-types"

// A "panel" object has no reference to its own parent - it only ever shows
// up as a tab-control's child - so PanelProperties (which needs the parent's
// id to open it for editing / know it's the only panel left) is handed the
// parent found by walking the tree, the same way editingTabContext resolves
// a tab-control from just its id elsewhere (see canvas.tsx).
// The field a new object is filled in through, focused once it is drawn: a
// Text's or Button's text, selected so typing replaces it and Enter finishes
// it (the user, 2026-10-07). Other types keep the focus where it was.
const FOCUS_ON_CREATE: Partial<Record<string, string>> = {
  text: "#text",
  button: "#text",
}

function findParentTabControl(objects: ScreenObject[], panelId: string): ScreenObject | null {
  for (const obj of objects) {
    if (obj.type === "switcher" && obj.children?.some((child) => child.id === panelId)) return obj
    if (obj.children && obj.children.length > 0) {
      const found = findParentTabControl(obj.children, panelId)
      if (found) return found
    }
  }
  return null
}

interface PropertyPanelProps {
  selectedObject: ScreenObject | null
  selectedObjects: ScreenObject[]
  onUpdateObject: (id: string, updates: Partial<ScreenObject>) => void
  /**
   * Declares the topics a text's placeholders name, when the field is left
   * (docs/2026-09-25-text-placeholders.md) - not on every keystroke, which
   * would declare every half-typed path on the way.
   */
  onDeclareTopics?: (topics: string[]) => void
  // Forwarded straight through to MultiSelectionProperties, which calls it
  // as (ids, updates) - the shape project-editor's updateObjects actually
  // implements. This said Array<{id, updates}> until 2026-08-22, matching
  // neither end: a wrong type in a component that only passes the function
  // along is invisible, because nothing here ever calls it.
  onUpdateObjects: (objectIds: string[], updates: Partial<ScreenObject>) => void
  currentScreen: any
  // An asset id, or undefined to clear it - not a colour. ScreenProperties
  // calls it with both.
  onUpdateScreenColors: (backgroundColor?: string, gridColor?: string) => void
  onRenameScreen: (name: string) => void
  onSetScreenMaster: (masterScreenId: string | undefined) => void
  onSetScreenShowMaster: (showMaster: boolean) => void
  onPatchScreen: (patch: Partial<ProjectScreen>) => void
  /** «Add history below», where the current page offers one (lib/chart-from-controls.ts). */
  onAddHistoryBelow?: () => void
  // The screen's size, for what places itself on it (the navigator).
  screenWidth: number
  screenHeight: number
  onSetScreenType: (type: ScreenType) => void
  onClearScreenIcon: () => void
  onSetScreenTheme: (themeId: string | undefined) => void
  typographies?: Typography[]
  onSetScreenTypography: (typography: string | undefined) => void
  projectAssets: ProjectAsset[]
  // The data URL is passed alongside the file because the caller has
  // already read it, and the hash that dedupes assets is computed from it.
  onAddAsset: (asset: ProjectAsset) => void
  topics: Topic[]
  /** The project's combined topics (lib/combined-topics.ts). */
  combinedTopics?: CombinedTopic[]
  /** The project's number format, for the placeholder picker's previews. */
  numberSeparators?: Separators
  fonts: ProjectFont[]
  /** The device's scale, when it gives one: text is then set in a style. */
  textScale?: TextScale
  colorDepth: "1bit" | "4bit" | "24bit"
  // false where the device animates nothing: no «Motion» for a diagram.
  deviceAnimates?: boolean
  setProjectSettingsTab: (tab: string) => void
  setShowProjectSettings: (show: boolean) => void
  onOpenIconPropertiesSelector: () => void
  // The hardware button last clicked in the device's frame: the screen's
  // panel shows its row (screen-properties.tsx).
  focusedHardwareButton: { id: string; key: number } | null
  // The object just put on the screen: its panel puts the focus on the field
  // it is filled in through (FOCUS_ON_CREATE), then says so.
  justCreatedId?: string | null
  onJustCreatedFocused?: () => void
  allScreens: any[]
  onSaveScreenButtonAction: (buttonId: string, action: any) => void
  supportsSoftwareButtons: boolean
  // Device-specific action ids the loaded DDF declares - offered as a button
  // action type by both button editors below. See lib/device-actions.ts.
  deviceActions: string[]
  // The device's buttons and swipes, listed in the screen's panel.
  hardwareButtons: HardwareButton[]
  nextId: number
  onIncrementNextId: () => void
  setIconSelectorContext: (context: IconSelectorContext | null) => void
  setShowIconSelector: (show: boolean) => void
  onSelectObject: (id: string | null, modifierKey?: boolean) => void
  editingTabContext: { tabControlId: string; panelId: string } | null
  onSetEditingTabContext: (context: { tabControlId: string; panelId: string } | null) => void
  onAddPanel: (tabControlId: string) => void
  // Ctrl+G and Ctrl+U as buttons (lib/object-groups.ts).
  onGroup?: () => void
  canGroup?: boolean
  /**
   * «Convert to» the other type of the object's family (lib/convert-
   * object.ts), with what the device draws to grey the rest.
   */
  onConvertObject?: (id: string, type: ConvertibleType) => void
  /** A cell made an area around the object alone in it, docked there or with a look (lib/cell-area.ts). */
  onMakeCellArea?: (id: string, own: { dock?: string; look?: string }) => void
  supportedObjectTypes?: readonly string[]
  onUngroup?: () => void
}

// Says which of the device's own values an object reads that the project's
// device does not supply (lib/device-topics.ts) - after a change of device -
// or that the project has not switched on.
function NotSupplied({ object, topics }: { object: ScreenObject; topics: Topic[] }) {
  const offered = useContext(DeviceTopicsContext)
  const { children: _children, ...own } = object
  const missing = missingDeviceTopics({ topics, screens: [own] }, offered)
  const off = batteryTopicsRead({ screens: [own] }).filter((name) => suppliedBy(offered, name) && !topics.some((t) => t.topic === name))
  if (missing.length + off.length === 0) return null
  return (
    <p className="px-3 py-2 text-xs text-amber-700 dark:text-amber-400" data-testid="not-supplied">
      <span className="font-mono">{[...missing, ...off].join(", ")}</span>: {missing.length > 0 ? NOT_SUPPLIED : SWITCHED_OFF}
    </p>
  )
}

// Whether it stands in a table put together by snapping (docs/2026-10-09-snap-tables.md).
function inSnapTable(screen: { objects?: any[] } | undefined, id: string): boolean {
  if (!screen) return false
  return isSnapTable(findParentOf(screen.objects ?? [], id)?.parent)
}

// Whether it stands directly in an area - one standing alone, a switcher's
// panel, or the screen itself (docs/2026-11-03-anchor-dock.md,
// docs/2026-11-16-areas.md).
function inFreeArea(screen: { objects?: any[] } | undefined, id: string): boolean {
  if (!screen) return false
  const found = findParentOf(screen.objects ?? [], id)
  return !!found && (found.parent === null || isArea(found.parent))
}

type FrameKey = "x" | "y" | "width" | "height"
type FrameLock = { locked: readonly FrameKey[]; hint: string; hidden?: readonly FrameKey[]; captions?: Partial<Record<FrameKey, string>>; values?: Partial<Record<FrameKey, number>> }

// What an object stretched in a table's cell asks of its column and row: the
// size it was drawn at, kept beside the one Stretch gives it. A width that
// comes from what the object shows is not one to set.
function stretchedMin(obj: ScreenObject): { width?: number; height?: number } {
  // Docked, across its dock: the least typed for it, 0 where none was.
  if (obj.properties?.dock && !obj.properties?.cell) {
    return Object.fromEntries(dockStretches(obj).map((axis) => [axis, dockedLeast(obj, axis) ?? 0]))
  }
  const cell = obj.properties?.cell
  if (!cell) return {}
  const least = obj.properties?.ownSize
  const anchor = cellAnchorOf(obj)
  const byContent = obj.type === "text" || obj.type === "switch" || obj.type === "button-group" || obj.type === "toggle-button" || obj.type === "button"
  return {
    ...(!byContent && anchor.x === "stretch" && typeof least?.width === "number" ? { width: least.width } : {}),
    ...(anchor.y === "stretch" && typeof least?.height === "number" ? { height: least.height } : {}),
  }
}

/**
 * What a table sets for the object being shown (lib/snap-table.ts): its
 * place and its width, when the object stands in a table's cell. Hidden in
 * its frame.
 */
function layoutFrameLock(
  screen: { objects?: any[] } | undefined,
  id: string,
): FrameLock | null {
  if (!screen) return null
  const found = findParentOf(screen.objects ?? [], id)
  if (!found) return null
  const placedBy = found.parent?.type
  // Docked in an area (lib/dock.ts): the area places and sizes it.
  const docked = found.parent === null || isArea(found.parent) ? findObjectById(screen.objects ?? [], id) : null
  if (docked && dockSets(docked).length > 0) {
    // Across its dock it takes the room: what Frame shows there is the least
    // it asks for, «Min W» or «Min H», 0 until one is typed (lib/dock.ts).
    const stretches = dockStretches(docked)
    const captions = { ...(stretches.includes("width") ? { width: "Min W" } : {}), ...(stretches.includes("height") ? { height: "Min H" } : {}) }
    const values = Object.fromEntries(stretches.map((axis) => [axis, dockedLeast(docked, axis) ?? 0]))
    return {
      locked: ["x", "y"],
      hint: "Docked: the area places it, and sizes it across its edge where it can stretch. Min W and Min H are the least it asks for there. See Position.",
      captions,
      values,
    }
  }
  if (!placedBy || !isContainerType(placedBy) || placedBy === "free") return null
  // In a table an object stands in its cell: x and y are the table's to
  // work out, and not shown (docs/2026-10-09-snap-tables.md). Its width is
  // its own - a free area's, a box's, a bar's set here, the column growing
  // with it - unless what it shows sets it, or it fills its cell.
  if (placedBy === TABLE_TYPE) {
    const obj = findObjectById(screen.objects ?? [], id)
    // A ring's diameter is its own (lib/layout.ts fit) - hidden, a dial
    // placed small stayed small (reported 2026-10-05, 64 px).
    if (obj?.type === "gauge" || obj?.type === "dial") {
      return { locked: [], hidden: ["x", "y"], hint: "The table places it in its cell. Its diameter is yours." }
    }
    const byContent = obj?.type === "text" || obj?.type === "switch" || obj?.type === "button-group" || obj?.type === "toggle-button" || obj?.type === "button"
    // Stretched, it fills its cell, and what it has of its own is the least
    // it asks of its column or row (ownSize,
    // lib/snap-table.ts): shown and typed as «Min W» and «Min H». A card
    // stretched across its cell kept 266 px nobody could see or change, and
    // its table stood 62 px over the screen's edge (the user, 2026-11-16).
    const min = obj ? stretchedMin(obj) : {}
    const captions = { ...(min.width !== undefined ? { width: "Min W" } : {}), ...(min.height !== undefined ? { height: "Min H" } : {}) }
    const stretched = { captions, values: min }
    if (byContent) {
      return { locked: [], hidden: ["x", "y", "width"], hint: "The table places it in its cell. Its width comes from what it shows.", ...stretched }
    }
    if (min.width !== undefined || min.height !== undefined) {
      return { locked: [], hidden: ["x", "y"], hint: "The table places it in its cell, and Stretch has it fill the cell: see Cell. Min W and Min H are the least it asks of its column and row.", ...stretched }
    }
    return { locked: [], hidden: ["x", "y"], hint: "The table places it in its cell. Its width and height are yours; its column grows with it." }
  }
  return {
    locked: ["x", "y", "width"],
    hint: "The container it is in places it and gives it its width. Move it within the container, or into a Free one to place it by hand.",
  }
}

// What sets the chosen object's width and height, for Frame (lib/size-source.ts).
function sizeSourceFor(screen: { objects?: any[] } | undefined, obj: ScreenObject, scale: LayoutScale) {
  const source = screen ? sizeSourceOf(screen.objects ?? [], obj.id, scale) : null
  return source ? { ...source, widthPx: obj.width, heightPx: obj.height } : null
}

export function PropertyPanel({
  selectedObject,
  selectedObjects,
  onUpdateObject: updateObject,
  onDeclareTopics,
  onUpdateObjects,
  currentScreen,
  onUpdateScreenColors,
  onRenameScreen,
  onSetScreenMaster,
  onSetScreenShowMaster,
  onPatchScreen,
  onAddHistoryBelow,
  screenWidth,
  screenHeight,
  onSetScreenType,
  onClearScreenIcon,
  onSetScreenTheme,
  typographies,
  onSetScreenTypography,
  projectAssets,
  onAddAsset,
  topics,
  combinedTopics = [],
  numberSeparators,
  fonts,
  textScale,
  colorDepth,
  deviceAnimates,
  setProjectSettingsTab,
  setShowProjectSettings,
  onOpenIconPropertiesSelector,
  focusedHardwareButton,
  justCreatedId,
  onJustCreatedFocused,
  allScreens,
  onSaveScreenButtonAction,
  supportsSoftwareButtons,
  deviceActions,
  hardwareButtons,
  nextId,
  onIncrementNextId,
  setIconSelectorContext,
  setShowIconSelector,
  onSelectObject,
  editingTabContext,
  onSetEditingTabContext,
  onAddPanel,
  onGroup,
  canGroup,
  onConvertObject,
  onMakeCellArea,
  supportedObjectTypes,
  onUngroup,
}: PropertyPanelProps) {
  // A size typed for an object stretched in a table's cell is its «Min W» or
  // «Min H» (stretchedMin): it goes where the table reads it. Left as a
  // plain width or height, the next layout pass put the kept size back.
  const onUpdateObject: typeof updateObject = (id, updates) => {
    const keys = Object.keys(updates)
    const min = selectedObject && id === selectedObject.id ? stretchedMin(selectedObject) : {}
    const sizeOnly = keys.length > 0 && keys.every((key) => key === "width" || key === "height")
    const drawn = {
      ...(min.width !== undefined && typeof updates.width === "number" ? { width: updates.width } : {}),
      ...(min.height !== undefined && typeof updates.height === "number" ? { height: updates.height } : {}),
    }
    if (!selectedObject || !sizeOnly || Object.keys(drawn).length === 0) return updateObject(id, updates)
    // Docked, only the least is typed - the area sets the size itself - and
    // 0 takes it away again.
    if (selectedObject.properties?.dock && !selectedObject.properties?.cell) {
      const least = Object.fromEntries(Object.entries({ ...selectedObject.properties?.ownSize, ...drawn }).filter(([, v]) => typeof v === "number" && v > 0))
      const { ownSize: _was, ...rest } = selectedObject.properties ?? {}
      return updateObject(id, { properties: Object.keys(least).length > 0 ? { ...rest, ownSize: least } : rest })
    }
    updateObject(id, { ...updates, properties: { ...selectedObject.properties, ownSize: { ...selectedObject.properties?.ownSize, ...drawn } } })
  }
  const handleManageTopics = () => {
    setProjectSettingsTab("topics")
    setShowProjectSettings(true)
  }

  const handleManageFonts = () => {
    setProjectSettingsTab("fonts")
    setShowProjectSettings(true)
  }

  const isMultiSelection = selectedObjects.length > 1
  const hasSelection = selectedObjects.length > 0

  // A Text or Button just drawn: its text, selected (FOCUS_ON_CREATE). A
  // moment later - the drawing mouse's own default focus would take it back.
  const panelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!justCreatedId || selectedObject?.id !== justCreatedId) return
    const selector = FOCUS_ON_CREATE[selectedObject.type]
    const later = setTimeout(() => {
      const field = selector ? panelRef.current?.querySelector<HTMLElement>(selector) : null
      field?.focus()
      if (field instanceof HTMLInputElement) field.select()
      // A Text's field shows chips (live-text-field.tsx): all of it selected
      // the same way.
      else if (field?.isContentEditable) {
        const range = document.createRange()
        range.selectNodeContents(field)
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
      }
      onJustCreatedFocused?.()
    }, 0)
    return () => clearTimeout(later)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [justCreatedId, selectedObject?.id])

  return (
    // @container/panel: the rows measure themselves against the panel, which
    // the user drags between 280 and 900 px - see
    // components/property-panel/fields/field-shell.tsx.
    <div ref={panelRef} className="@container/panel p-4 space-y-6 min-h-[560px] overflow-y-auto">
      {hasSelection && (
        <div className="flex items-start gap-2 mb-3">
          <h3 className="text-sm font-medium">
            {isMultiSelection ? (
              <>
                Multiple Objects Selected{" "}
                <span className="text-xs font-normal text-muted-foreground">({selectedObjects.length} items)</span>
              </>
            ) : selectedObject ? (
              <>
                <span data-testid="object-type">{objectTypeLabel(selectedObject.type)}</span>{" "}
                <span className="text-xs font-normal text-muted-foreground">{selectedObject.id}</span>
              </>
            ) : null}
          </h3>
          {/* Beside the heading, not in it: the heading says the type and id alone. */}
          {!isMultiSelection && selectedObject && onConvertObject && (
            <span className="ml-auto">
              <ConvertToMenu
                object={selectedObject}
                supportedObjectTypes={supportedObjectTypes}
                onConvert={(type) => onConvertObject(selectedObject.id, type)}
              />
            </span>
          )}
        </div>
      )}

      {hasSelection ? (
        <>
          {isMultiSelection ? (
            <MultiSelectionProperties
              selectedObjects={selectedObjects}
              onUpdateObjects={onUpdateObjects}
              onGroup={onGroup}
              canGroup={canGroup}
            />
          ) : selectedObject ? (
            <SizeSourceContext.Provider value={sizeSourceFor(currentScreen, selectedObject, { pixelsPerMm: textScale?.pixelsPerMm ?? FALLBACK_SCALE.pixelsPerMm, fonts })}>
            <FrameLockContext.Provider value={layoutFrameLock(currentScreen, selectedObject.id)}>
              <NotSupplied object={selectedObject} topics={topics} />
              {isSnapTable(selectedObject) && <SnapTableProperties selectedObject={selectedObject} onUpdateObject={onUpdateObject} />}
              {selectedObject.type === "free" && <FreeProperties title={isCellArea(selectedObject) ? "Cell" : "Area"} selectedObject={selectedObject} onUpdateObject={onUpdateObject} colorDepth={colorDepth} scale={{ pixelsPerMm: textScale?.pixelsPerMm ?? FALLBACK_SCALE.pixelsPerMm, fonts }} />}
              {inSnapTable(currentScreen, selectedObject.id) && selectedObject.properties?.cellArea !== true && <SnapCellProperties selectedObject={selectedObject} onUpdateObject={onUpdateObject} onMakeCell={onMakeCellArea} />}
              {inFreeArea(currentScreen, selectedObject.id) && <FreePositionProperties selectedObject={selectedObject} onUpdateObject={onUpdateObject} />}


              {selectedObject.type === "text" && (
                <LabelProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  onDeclareTopics={onDeclareTopics}
                  topics={topics}
                  combinedTopics={combinedTopics}
                  numberSeparators={numberSeparators}
                  fonts={fonts}
                  textScale={textScale}
                  colorDepth={colorDepth}
                  onManageFonts={handleManageFonts}
                  allScreens={allScreens}
                />
              )}

              {selectedObject.type === "navigator" && (
                <NavigatorProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  fonts={fonts}
                  onManageFonts={handleManageFonts}
                  screenWidth={screenWidth}
                  screenHeight={screenHeight}
                />
              )}

              {selectedObject.type === "chart" && (
                <ChartProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  colorDepth={colorDepth}
                  fonts={fonts}
                  onManageFonts={handleManageFonts}
                  topics={topics}
                  onManageTopics={handleManageTopics}
                />
              )}

              {selectedObject.type === "energy-diagram" && (
                <EnergyDiagramProperties
                  selectedObject={selectedObject}
                  deviceAnimates={deviceAnimates}
                  onUpdateObject={onUpdateObject}
                  fonts={fonts}
                  onManageFonts={handleManageFonts}
                  topics={topics}
                  onManageTopics={handleManageTopics}
                  combinedTopics={combinedTopics}
                  numberSeparators={numberSeparators}
                  onDeclareTopics={onDeclareTopics}
                  projectAssets={projectAssets}
                  colorDepth={colorDepth}
                  onOpenNodeIcon={(nodeId) => {
                    setIconSelectorContext({ type: "energy-node", nodeId })
                    setShowIconSelector(true)
                  }}
                  allScreens={allScreens}
                />
              )}

              {selectedObject.type === "camera" && (
                <CameraProperties selectedObject={selectedObject} onUpdateObject={onUpdateObject} />
              )}
              {selectedObject.type === "clock" && <ClockProperties selectedObject={selectedObject} onUpdateObject={onUpdateObject} fonts={fonts} colorDepth={colorDepth} onManageFonts={handleManageFonts} />}
              {selectedObject.type === "box" && (
                <BoxProperties 
                  selectedObject={selectedObject} 
                  onUpdateObject={onUpdateObject}
                  colorDepth={colorDepth}
                  allScreens={allScreens}
                />
              )}

              {selectedObject.type === "line" && (
                <LineProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  colorDepth={colorDepth}
                  allScreens={allScreens}
                />
              )}

              {selectedObject.type === "live-line" && (
                <MqttDataLineProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  topics={topics}
                  onManageTopics={handleManageTopics}
                  colorDepth={colorDepth}
                  allScreens={allScreens}
                />
              )}

              {selectedObject.type === "icon" && (
                <IconProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  projectAssets={projectAssets}
                  colorDepth={colorDepth}
                  onOpenIconSelector={onOpenIconPropertiesSelector}
                  topics={topics}
                  combinedTopics={combinedTopics}
                  onOpenLiveIconSelector={(liveValueId, target) => {
                    setIconSelectorContext({ type: "live-value-rule", liveValueId, target })
                    setShowIconSelector(true)
                  }}
                  allScreens={allScreens}
                  textScale={textScale}
                />
              )}

              {isArcType(selectedObject.type) && (
                <ArcLevelProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  topics={topics}
                  combinedTopics={combinedTopics}
                  onManageTopics={handleManageTopics}
                  fonts={fonts}
                  textScale={textScale}
                  colorDepth={colorDepth}
                  onManageFonts={handleManageFonts}
                />
              )}

              {isLevelType(selectedObject.type) && (
                <LevelIndicatorProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  topics={topics}
                  combinedTopics={combinedTopics}
                  onManageTopics={handleManageTopics}
                  fonts={fonts}
                  textScale={textScale}
                  colorDepth={colorDepth}
                  onManageFonts={handleManageFonts}
                  allScreens={allScreens}
                />
              )}

              {selectedObject.type === "button" && (
                <SoftwareButtonProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  projectAssets={projectAssets}
                  fonts={fonts}
                  textScale={textScale}
                  colorDepth={colorDepth}
                  onOpenIconSelector={() => {
                    setIconSelectorContext({ type: "software-button" })
                    setShowIconSelector(true)
                  }}
                  onManageFonts={handleManageFonts}
                  allScreens={allScreens}
                  deviceActions={deviceActions}
                  onPopup={isPopup(currentScreen)}
                  currentScreenId={currentScreen?.id}
                  combinedTopicNames={combinedTopics.map((ct) => ct.name)}
                  localTopics={topics.filter((t) => t.local).map((t) => t.topic)}
                />
              )}

              {selectedObject.type === "time-field" && (
                <TimeFieldProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  topics={topics}
                  onManageTopics={handleManageTopics}
                  fonts={fonts}
                  textScale={textScale}
                  colorDepth={colorDepth}
                  onManageFonts={handleManageFonts}
                />
              )}

              {selectedObject.type === "text-field" && (
                <TextFieldProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  topics={topics}
                  onManageTopics={handleManageTopics}
                  fonts={fonts}
                  textScale={textScale}
                  colorDepth={colorDepth}
                  onManageFonts={handleManageFonts}
                />
              )}

              {hasSwitchStates(selectedObject.type) && (
                <SwitchProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  topics={topics}
                  onManageTopics={handleManageTopics}
                  projectAssets={projectAssets}
                  fonts={fonts}
                  textScale={textScale}
                  colorDepth={colorDepth}
                  onOpenIconSelector={(stateIndex, slot) => {
                    setIconSelectorContext({ type: "switch-state", stateIndex, slot })
                    setShowIconSelector(true)
                  }}
                  onManageFonts={handleManageFonts}
                  allScreens={allScreens}
                  nextId={nextId}
                  onIncrementNextId={onIncrementNextId}
                />
              )}

              {selectedObject.type === "switcher" && (
                <TabControlProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  topics={topics}
                  onManageTopics={handleManageTopics}
                  onSelectObject={onSelectObject}
                  editingTabContext={editingTabContext}
                  onSetEditingTabContext={onSetEditingTabContext}
                  onAddPanel={onAddPanel}
                />
              )}

              {selectedObject.type === "group" && (
                <GroupProperties selectedObject={selectedObject} onUpdateObject={onUpdateObject} onUngroup={onUngroup} />
              )}

              {selectedObject.type === "panel" && (
                <PanelProperties
                  selectedObject={selectedObject}
                  onUpdateObject={onUpdateObject}
                  parentTabControl={findParentTabControl(currentScreen.objects, selectedObject.id)}
                  onSelectObject={onSelectObject}
                  colorDepth={colorDepth}
                />
              )}
            </FrameLockContext.Provider>
            </SizeSourceContext.Provider>
          ) : null}
        </>
      ) : (
        <>
          {/* The same header line every object gets, for the one thing that
              is not an object. The screen panel used to carry a heading of
              its own; since the rebuild its headings are section names like
              everywhere else, so the title belongs here. */}
          <div>
            <h3 className="text-sm font-medium mb-3">
              Screen <span className="text-xs font-normal text-muted-foreground">{currentScreen?.name}</span>
            </h3>
          </div>
          <ScreenProperties
            currentScreen={currentScreen}
            onUpdateScreenColors={onUpdateScreenColors}
            onSetScreenTheme={onSetScreenTheme}
            typographies={typographies}
            onSetScreenTypography={onSetScreenTypography}
            projectAssets={projectAssets}
            colorDepth={colorDepth}
            allScreens={allScreens}
            onRenameScreen={onRenameScreen}
            onSetScreenMaster={onSetScreenMaster}
            onSetScreenShowMaster={onSetScreenShowMaster}
            onPatchScreen={onPatchScreen}
            onAddHistoryBelow={onAddHistoryBelow}
            onSetScreenType={onSetScreenType}
            combinedTopics={combinedTopics}
            onOpenScreenLiveIconSelector={(target) => {
              setIconSelectorContext({ type: "screen-live-rule", screenId: currentScreen.id, target })
              setShowIconSelector(true)
            }}
            onOpenScreenIconSelector={() => {
              setIconSelectorContext({ type: "screen-icon", screenId: currentScreen.id })
              setShowIconSelector(true)
            }}
            onClearScreenIcon={onClearScreenIcon}
            supportsSoftwareButtons={supportsSoftwareButtons}
            hardwareButtons={hardwareButtons}
            onSaveScreenButtonAction={onSaveScreenButtonAction}
            topics={topics}
            onManageTopics={handleManageTopics}
            deviceActions={deviceActions}
            focusedButton={focusedHardwareButton}
          />
        </>
      )}
    </div>
  )
}
