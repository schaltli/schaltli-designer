"use client"

import type { CombinedTopic } from "@/lib/combined-topics"
import { withCardsFollowing, withCardsGrown } from "@/lib/free-min-size"
import { RANGE_LABELS, type TimeRange } from "@/lib/chart"
import type { LiveValue } from "@/lib/live-value"
import { ROLE_PALETTE } from "@/lib/control-palette"
import { LEVEL_DEFAULT_THICKNESS } from "@/lib/level-shape"
import { useState, useCallback, useMemo, useEffect, useRef, type Dispatch, type SetStateAction } from "react"
import { flushSync } from "react-dom"
import { buildMockEngine } from "@/lib/mock-engine"
import { isLocalTopic, localInitialValues } from "@/lib/local-topics"
import { isDeviceTopic, suppliedBy, type DeviceTopic } from "@/lib/device-topics"
import { BATTERY_ENTRY, BATTERY_ROW_ICON, batteryOn, batteryPrebuilt, DISPLAY_BATTERY, suppliesBattery } from "@/lib/device-battery"
import { DeviceTopicsContext } from "@/components/device-topics-context"
import { formatWrite, type WriteFormat } from "@/lib/scaled-value"
import { splitTopicPath } from "@/lib/json-path"
import { historySubscriptions } from "@/lib/chart-preview"
import { moved, narrowed, openView, set as setRange, widened, type RangeView } from "@/lib/chart-range"
import { isRangeAction } from "@/lib/chart"
import { historyBelowOf, withHistoryBelow } from "@/lib/chart-from-controls"
import { getActivePanel, getLiveValueFromTopic, getPreviewValueFromTopic, placeholderScope, previewHeardTopics, projectSubscriptionTopics } from "@/lib/render-screen"
import { pressedMessage, usesButtonValues } from "@/lib/button-values"
import type { PlaceholderScope } from "@/lib/placeholders"
import { adjustedLevel, adjustedValue, adjustTargetOf } from "@/lib/adjust-level"
import { adoptCombinedTopics, blockFont, blockTable, buildEntry, defaultOptions, type BausteinBuildResult, type BausteinOptions } from "@/lib/bausteine"
import { readTopicsOf, type CatalogEntry } from "@/lib/ha-discovery"
import { convertInTree, type ConvertibleType } from "@/lib/convert-object"
import { entryIcons, entryIconsNow } from "@/lib/prebuilt-icons"
import { useMqttConnection } from "@/hooks/use-mqtt-connection"
import { Canvas } from "./canvas/canvas"
import { PropertyPanel } from "./property-panel/property-panel"
import { Slider } from "./ui/slider"
import { Button } from "./ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu"
import { IconSelectorModal } from "./icon-selector-modal"
import { ScreensPanel } from "./screens-panel/screens-panel"
import { ProjectSettingsDialog } from "./project-settings-dialog"
import { ListenViewer } from "./listen-viewer"
import { ExportDialog } from "./export-dialog"
import { DeployDialog } from "./deploy-dialog"
import { VersionHistoryDialog } from "./version-history-dialog"
import { StartupDeviceGate } from "./startup-device-gate"
import { DEMO_INSTALL_URL, useDemoMode } from "@/hooks/use-demo-mode"
import { ObjectTreePanel } from "./object-tree/object-tree-panel"
import { TopicValuesPanel } from "./topic-values-panel"
import { calculateTextObjectHeight } from "@/lib/font-utils"
import { insertObjectInOrder, sortObjectsByDrawingOrder } from "@/lib/object-order"
import { withIntegerProjectGeometry } from "@/lib/integer-geometry"
import { resolveMasterScreen } from "@/lib/hardware-button-actions"
import { firstScreenToOpen, isMainScreen, isPopup, withScreenType, type ScreenType } from "@/lib/popup"
import { describeNeighbourSide, neighboursOf, pagedScreen, withGraphMended, type ScreenDock, type ScreenEdge } from "@/lib/screen-graph"
import { SwipeNeighbours } from "./canvas/swipe-neighbours"
import { describeDeviceAction } from "@/lib/device-actions"
import {
  findObjectById,
  findParentOf,
  updateObjectById,
  updateObjectsById,
  insertObjectIntoParent,
  canDropAsChildOf,
  movedTogether,
  moveObjectsToParent,
  type MoveAnchor,
} from "@/lib/object-tree"
import {
  childOrigin,
  containerOf,
  editingContainerAfterSelecting,
  groupObjects,
  groupRefusal,
  isGroup,
  normalizeProjectGroups,
  translateObject,
  ungroupObject,
  withFreshIds,
} from "@/lib/object-groups"
import { layoutProject, layoutScaleOf, type LayoutScale } from "@/lib/layout"
import { withFillWhereGivenRoom } from "@/lib/table-fill"
import { FORMAT_VERSION, migrateToAreas } from "@/lib/area-migration"
import type { ScreenArea } from "@/lib/area"
import { withThemeSwitchAssets } from "@/lib/navigator-entries"
import { SCREEN_MENU_GONE, usesScreenMenu } from "@/lib/screen-menu"
import { TTF_FONT_LOADED_EVENT } from "@/lib/size-scale"
import { applySnapDrop, deleteObjects, firstInReadingOrder, isSnapTable, moveOutOf, withTableSize, type SnapDrop, type SnapSide } from "@/lib/snap-table"
import { canPasteBeside, canPasteReplacing, pasteBeside, pasteReplacing } from "@/lib/paste-beside"
import type { EditMenuActions } from "@/components/edit-menu-items"

import { cn } from "@/lib/utils"
import { FilePlus2, LayoutTemplate, PackageCheck, Upload, Download, AlertTriangle, Sparkles, Rocket, History, CircleHelp, Save, SaveAll, Undo2, Redo2 } from "lucide-react"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip"
import { HANDBOOK_URL } from "@/lib/handbook"
import { useToast, toast as showToast } from "@/hooks/use-toast"
import { projectOnCurrentFonts, projectOnDevice } from "@/lib/project-device"
import { findDeviceUpgrade, type DeviceUpgrade } from "@/lib/device-upgrade"
import { useProjectHistory, type HistoryEntry } from "@/hooks/use-project-history"
import { areaMovedInto, moveIntoArea } from "@/lib/drop-into-free"
import { cellAreaId, withCellArea } from "@/lib/cell-area"
import { carryObjects, type CarryTarget } from "@/lib/carry"
import { DEFAULT_SEPARATORS, projectSeparators, referencedTopics } from "@/lib/placeholders"
import { fontFor, resolveScale, screenTextScale, stepKindOf, stepUpdates, inFont, styledFont, TEXT_STYLES, withHonestSteps, type TextStyle } from "@/lib/size-scale"
import { createProjectOnServer, useProjectSave, type SaveResult } from "@/hooks/use-project-save"
import { SaveProjectDialog } from "./save-project-dialog"
import { NewProjectDialog } from "./new-project-dialog"
import { SaveTemplateDialog } from "./save-template-dialog"
import { withTemplate, type Template } from "@/lib/templates"
import { LeaveProjectDialog, type LeaveChoice } from "./leave-project-dialog"
import { ProjectsPanel } from "./projects-panel"
import { DemoModeSwitch, demoSwitchFloat } from "./demo-mode-switch"
import { ManageScreens } from "./manage-screens/manage-screens"
import { DEMO_REFUSES, demoRefusalToast } from "./demo-refusal"
import { DEMO_COUNTING_URL, trackDemo, useDemoTracking } from "@/hooks/use-demo-tracking"
import { mergeNeeds, packClipboard, pastedObjects as objectsFromClipboard, pasteScreen, unpackClipboard, type ClipboardPayload } from "@/lib/clipboard-transfer"
import { copyText } from "@/lib/copy-text"
import { DemoScenePanel } from "./demo-scene-panel"
import { DemoPhoneStart, useDemoPhonePage } from "./demo-phone-start"
import { ProjectList } from "./project-list"
import { deleteDraft, draftKeyForName, getDraft, newUntitledDraftKey, putDraft } from "@/lib/project-draft"
import { sameProjectName } from "@/lib/project-name"
import { couldNotOpen, readSavedProject, type SavedProjectRead } from "@/lib/saved-project-read"
import {
  listDeviceDescriptionFiles,
  loadDeviceDescriptionByPath,
  resolveDeviceForProject,
  resolveDeviceFromEmbeddedDdf,
  resolveRotatedScreenSize,
  type Typography,
} from "@/lib/device-description"
import { downloadEditableProject } from "@/lib/project-zip"
import { assertReadableGeneration } from "@/lib/system-generation"
import { declaresTouch, migrateProject, objectTypeLabel } from "@/lib/object-types"
import { DEFAULT_THEME_ID, defaultThemeIdFor, THEME_COMMAND_TOPIC, THEME_STATE_TOPIC, themeFor, variantFromTopic, type Variant } from "@/lib/themes"
import { ThemeViewContext } from "@/components/property-panel/theme-context"
import { FooterSwitch } from "@/components/footer-switch"
import { BrokerListener } from "@/components/broker-listener"
import { TopicAdderContext, type NewTopic } from "@/components/topic-adder-context"
import { brokerStore, useHeardTopics, useListenGeneration, useListening } from "@/lib/broker-store"
import type { ObjectType } from "@/lib/object-types"
import {
  askedValueAnswered,
  askedValueDeadline,
  LEVEL_AWAIT_MS,
  LEVEL_PUBLISH_MIN_MS,
  sameLevel,
  SWITCH_AWAIT_MS,
  type AskedValue,
} from "@/lib/asked-value"
import { blockPartsRoom, fittedBlockCard } from "@/lib/block-card"
import { Palette, type PaletteTab } from "@/components/palette/palette"
import { PrebuiltRows } from "@/components/palette/prebuilt-rows"
import { PartRows } from "@/components/palette/part-rows"
import { OPEN_BLOCK_MENU_EVENT } from "@/components/listen-viewer"

/**
 * A project as it opens, on the fonts its device sets text in now: when the
 * device's description replaces fonts the project still names (the colour
 * boards' 1-bit fonts, 2026-11-02), it moves onto that description and says
 * so - how many objects, and which texts no longer fit their box. The project
 * then shows as changed; saving keeps it. Every door a project comes in
 * through calls this (docs/2026-11-01-4bit-fonts.md, decision 2).
 */
export async function withCurrentFonts(project: Project): Promise<Project> {
  const moved = await projectOnCurrentFonts(project)
  if (!moved) return project
  const tooWide = moved.tooWide.length > 0 ? ` No longer fits its box: ${moved.tooWide.join(", ")}.` : ""
  showToast({
    title: "Fonts updated",
    description: `${moved.moved} object(s) now use the device's new fonts.${tooWide} Save to keep the change.`,
  })
  return moved.project
}

export interface ScreenObject {
  id: string
  type: ObjectType
  x: number
  y: number
  width: number
  height: number
  properties: Record<string, any>
  zIndex: number
  // Only meaningful on "switcher" (whose children must all be "panel"),
  // "panel" (whose children are arbitrary regular objects) and "group"
  // (anything but a switcher or a panel; the designer's alone, see
  // lib/object-groups.ts) - every other type is always a leaf. Child coordinates are relative to this object's
  // own (x, y) origin, not absolute screen coordinates - this is what makes
  // moving/duplicating a tab-control (or, later, any container) a single
  // coherent operation instead of manually re-translating every descendant.
  // A "panel" has no x/y/width/height of its own beyond the defaults - it
  // always fills its parent tab-control's box exactly, since only one panel
  // is ever shown at a time in that same screen region.
  children?: ScreenObject[]
  // Locked in the object tree: the canvas neither selects, moves nor resizes
  // it, and clicks go through to what lies under it. It stays selectable in
  // the tree, for its properties. Made for a screen-sized icon at the bottom
  // - since 2026-09-28 the way a screen gets a picture behind it - which
  // would otherwise catch every click on the canvas (#24). The designer's
  // alone: no device reads it.
  locked?: boolean
}

export interface SnapGuide {
  id: string
  type: "vertical" | "horizontal"
  position: number
  visible: boolean
}

export interface Project {
  name: string
  screens: ProjectScreen[]
  assets: ProjectAsset[]
  fonts: ProjectFont[] // Added fonts to the project interface
  hardwareButtons: HardwareButton[] // Added hardware buttons to the project interface
  snapGuides: SnapGuide[]
  settings: ProjectSettings
  topics: Topic[]
  // Topics the project computes from others (lib/combined-topics.ts,
  // docs/2026-10-07-live-values.md decisions 10-15).
  combinedTopics?: CombinedTopic[]
  nextId: number // Added nextId for incremental ID generation
  screenWidth: number
  screenHeight: number
  adornment?: string // SVG data for project adornment
  adornmentDrawingArea?: {
    // Where the screen sits within the adornment SVG's own coordinate
    // space - read off adornment.svg's <rect id="screen"> at DDF-import
    // time (lib/device-description.ts's extractScreenRect), not hand-
    // authored.
    x: number
    y: number
    width: number
    height: number
  }
  // The loaded device's own DDF zip, raw bytes as base64 - embedded whole
  // (not the denormalized fields above, which stay for backward-compat
  // reading of older projects) so this project is self-contained: opening
  // it never needs to re-resolve a device from this instance's public/ddf/
  // again. Written to project.zip as _source/ddf.zip on download, read
  // back on upload. Undefined = project predates this field, or was
  // created before any device was chosen. See docs/nested-provenance.md's
  // "Version compatibility" > Fall 1.
  embeddedDdfZipBase64?: string
}

export interface ProjectScreen {
  id: string
  name: string
  objects: ScreenObject[]
  // The screen is an area (docs/2026-11-16-areas.md, lib/area.ts): its
  // Padding and Gap for what is docked on it. `areaSize` is written by the
  // layout while what is docked needs more than the panel: how far the
  // area has grown past it, for the editor to draw. No device reads either.
  area?: ScreenArea
  areaSize?: { width: number; height: number }
  // Screen background color - inherited from the master when unset, and
  // needs no override-none flag: undefined
  // already unambiguously means "inherit, or fall back to white"
  // (screens-panel.tsx's addScreen never sets this at creation, so there's
  // no existing "explicit white" state to confuse it with - see
  // lib/master-screen.ts's resolveBackgroundColor).
  backgroundColor?: string
  gridColor?: string // Grid color (auto-calculated if not set)
  // This screen's theme; undefined = its master's (lib/themes.ts themeFor),
  // the same "undefined inherits" convention as backgroundColor above. A
  // master always has one.
  themeId?: string
  // This screen's typography, by name; undefined = its master's, else
  // "Standard" (lib/size-scale.ts typographyNameOf) - beside the theme,
  // since the two are the screen's look (user, 2026-09-30).
  typography?: string
  buttonActions?: Record<string, HardwareButtonAction> // Screen-specific button actions (buttonId -> action)
  // Master-screen mechanism: a screen with isMaster:true is a normal
  // ProjectScreen whose objects get merged onto every screen that
  // references it via masterScreenId - visible everywhere it's assigned,
  // but only ever editable on the master screen itself. Multiple masters
  // can exist; a normal screen picks at most one. Master screens never
  // appear as a "Go to Screen" target, in next/previous-screen navigation,
  // or in the flattened device export (lib/project-zip.ts inlines their
  // objects into each assigned screen instead).
  isMaster?: boolean
  // "popup": out of next/previous and every «Go to Screen» picker, opened
  // over the current screen by «Open Popup»; its master gives the theme
  // only, «Show master» is always off. Absent: a main screen. See
  // lib/popup.ts, docs/2026-10-06-popup-screens.md.
  screenType?: "popup"
  masterScreenId?: string
  // Per-screen opt-out for its assigned master (irrelevant when
  // masterScreenId is unset). Default true.
  showMaster?: boolean
  // Same asset library/picker as icon/SoftwareButton objects
  // (project.assets, IconSelectorModal) - not meaningful on a master
  // screen (never appears in navigation), so the picker for it is hidden
  // there (project-settings-dialog.tsx's Screens tab). Purely designer-side
  // for now (2026-08-11): not yet exported to the device or rendered by
  // any firmware - added ahead of an M5 Dial screen-switch navigator
  // overlay that doesn't exist yet, same as buttonActions/HardwareButton
  // fields were added ahead of their own firmware dispatch.
  iconAssetId?: string
  // The screen icon made live (docs/2026-10-08-navigator.md decision 6): a
  // live value whose Otherwise is iconAssetId. See lib/screen-icon.ts.
  iconLive?: LiveValue
  // «Hide screen» (docs/2026-10-08-navigator.md decision 3): out of
  // next/previous and the navigator, still a «Go to Screen» target. A main
  // screen only. Absent: shown.
  hidden?: boolean
  // Off the main row: docked on an edge of another screen
  // (docs/2026-10-17-screen-graph.md, lib/screen-graph.ts). Absent: in the
  // main row, in list order - or apart, when hidden, a popup or a master.
  dock?: ScreenDock
  // The span its charts open with (docs/2026-10-16-charts.md, decision 15).
  // Absent: 24 hours. Set only on a screen that shows charts.
  timeRange?: TimeRange
}

export interface ProjectAsset {
  id: string
  name: string
  type: "svg" | "icon" | "image"
  data: string
  size?: number
}

// What an icon selection is *for* - which of the several places in the UI
// asked for an icon, so handleIconSelect knows where to put the answer.
//
// Named and exported rather than left inline on the useState, because
// property-panel.tsx forwards the setter and had been declaring `type:
// string` for it: wide enough to accept a typo at every call site it makes,
// and incompatible with the real setter, which is what the type checker was
// complaining about until 2026-08-22.
export interface IconSelectorContext {
  type: "canvas" | "icon-properties" | "software-button" | "screen-icon" | "switch-state" | "live-value-rule" | "screen-live-rule" | "energy-node"
  // An energy diagram's node (docs/2026-10-11-energy-diagram.md).
  nodeId?: string
  screenId?: string
  stateIndex?: number
  // Which of a Switch state's two icon slots this selection targets - only
  // meaningful for type "switch-state". Defaults to "normal" (not required
  // at every call site, since it was added after "switch-state" itself -
  // see the Active Icon addition, 2026-08-14).
  slot?: "normal" | "active"
  // A live icon's result (docs/2026-10-07-live-values.md): which live value,
  // and a rule's index, Otherwise or No value yet.
  liveValueId?: string
  target?: number | "otherwise" | "noValueYet"
}

export interface ProjectFont {
  id: string
  name: string
  displayName: string
  path: string // Path within the project, e.g., "fonts/myfont.bdf"
  size: number // Font size in pixels
  data?: string // Font data (e.g., BDF content) - only loaded when project is active
  internalName?: string // Internal font name from fontmap.json (e.g., "u8g2_font_helvR08_tf")
  ascent?: number // Font ascent in pixels
  descent?: number // Font descent in pixels
  // "bdf" (default when unset) is a pixel font drawn manually via BDFFont.
  // "ttf" is a real font registered with the browser (lib/ttf-font-registry.ts)
  // and rendered through the canvas's normal ctx.font text path.
  format?: "bdf" | "ttf"
  // The family and weight the device's DDF gives it, for text styles
  // (docs/2026-09-30-size-scale.md). A font added by hand has neither.
  family?: string
  weight?: "regular" | "bold"
  // From the DDF, for a 4-bit face (docs/2026-11-01-4bit-fonts.md): its
  // depth, the height of its capitals a style picks it by, and the 1-bit
  // fonts it stands in for.
  bpp?: 1 | 4
  capHeight?: number
  replaces?: string[]
  // Distance from a TTF font's top to its baseline, measured once when the
  // font is added (add-ttf-font-dialog.tsx) from the browser's own text
  // metrics. Only meaningful for format "ttf" - a BDF carries its ascent
  // explicitly instead. It was already being written into saved projects
  // while undeclared here; declaring it is the honest half of that, since
  // the data is in users' files either way.
  baselineOffset?: number
}

export interface PropertyPanelProps {
  selectedObject: ScreenObject | null
  selectedObjects: ScreenObject[]
  onUpdateObject: (objectId: string, updates: Partial<ScreenObject>) => void
  onUpdateObjects: (objectIds: string[], updates: Partial<ScreenObject>) => void
  currentScreen: ProjectScreen
  onUpdateScreenColors: (backgroundColor?: string, gridColor?: string) => void
  projectAssets: ProjectAsset[]
  onAddAsset: (asset: ProjectAsset) => void
  topics: Topic[]
  fonts: ProjectFont[] // Added fonts prop to PropertyPanelProps
  colorDepth: "1bit" | "4bit" | "24bit" // Added color depth for color picker
  setProjectSettingsTab: (tab: string) => void
  setShowProjectSettings: (show: boolean) => void
  onOpenIconPropertiesSelector?: () => void // Added handler for icon properties selector
  // Hardware button props
  focusedHardwareButton: { id: string; key: number } | null
  allScreens: ProjectScreen[]
  onSaveScreenButtonAction: (buttonId: string, action: HardwareButtonAction | null) => void
  // ID generation for sub-objects
  nextId: number
  onIncrementNextId: () => void
}

export interface ProjectSettings {
  // The form the project has (lib/area-migration.ts FORMAT_VERSION): absent
  // in one saved before areas (docs/2026-11-16-areas.md), which is brought
  // to them on load, once.
  formatVersion?: number
  exportFormat: "esp32" | "arduino" | "json"
  gridSize: number
  snapTolerance: number
  snapGrid: string // JSON string like {"horizontal":[4, 200], "vertical":[20,40,60]}
  // Settings › Cards (docs/2026-11-03-card.md, lib/card.ts): every card's
  // corner radius, edge and padding; unset values at their defaults.
  cards?: { radiusMm?: number; edgePx?: number; accentEdgePx?: number; paddingMm?: number; buttonRadiusMm?: number }
  selectedIconAssetId?: string // Temporary storage for selected icon
  colorDepth: "1bit" | "4bit" | "24bit" // Screen color depth
  supportsSoftwareButtons?: boolean // Hardware supports software buttons (touch screen)
  deviceId?: string // ID of the loaded Device Description File, if any
  deviceName?: string // Display name of the loaded device
  supportedObjectTypes?: string[] // Object types the device's firmware actually renders; undefined = no restriction
  // Device-specific action ids the loaded DDF declares (deviceActions[] in
  // device.json) - what the "Device Action" button-action type offers, in
  // exactly the order the device named them. Undefined/empty = this device
  // offers none and the option stays hidden. See lib/device-actions.ts.
  deviceActions?: string[]
  // What the device's firmware can do beyond its object types, from the same
  // DDF (device contract §1): "local-topics". What Deploy asks a device that
  // lacks it to be brought up to (lib/deploy-plan.ts).
  supportedFeatures?: string[]
  // What the device supplies itself, from the DDF (lib/device-topics.ts).
  deviceTopics?: DeviceTopic[]
  // How placeholders in texts write numbers (docs/2026-09-25-text-placeholders.md):
  // the two characters are all a device reads, so a new country never needs
  // firmware. Absent in a project saved before 2026-09-25, which then gets
  // Switzerland's (lib/placeholders.ts projectSeparators).
  decimalSeparator?: string
  thousandsSeparator?: string
  // The language a Clock writes days and months in (docs/2026-12-06-clock.md,
  // decision 17): de, en, fr or it; absent = de.
  dateLanguage?: string
  // The PIN that guards the device's settings (docs/2026-11-18-device-
  // settings.md decision 8, lib/device-settings.ts): 4 to 6 digits, absent
  // for none. Goes to the device with every deploy; never into a template.
  settingsPin?: string
  // Identity of the DDF this project was last built against - the hash of
  // that DDF's exact bytes, see lib/ddf-name.ts. Not a version and has no
  // ordering: it answers "same DDF or a different one", which is the only
  // question anyone ever actually asked the ddfVersion it replaced
  // (2026-08-21). The system's one *version* is settings-independent, see
  // lib/system-generation.ts. Undefined = project predates this field.
  ddfHash?: string
  // How the device is physically mounted relative to its native (0deg)
  // orientation - swaps screenWidth/screenHeight at 90/270 (see
  // lib/device-description.ts's resolveRotatedScreenSize). Only ever set via
  // Project Settings, never at project creation. Undefined (old projects,
  // or a device with no DDF screen.allowedRotations) means native/0.
  // Existing objects are NOT repositioned when this changes - they can end
  // up outside the new screen bounds, which is deliberate (see
  // project-settings-dialog.tsx's rotation picker): a real device mounted
  // rotated needs the same honest "here's what's now off-screen" signal a
  // designer redesigning for it would want, not an auto-layout guess.
  rotation?: 0 | 90 | 180 | 270
  // "android" routes ExportDialog to exportAndroidProject() (generic JSON +
  // PNG bundle, lib/android-export.ts) instead of the firmware BMP/PBM
  // exporter. Undefined/"firmware" = existing behavior, unchanged.
  devicePlatform?: "firmware" | "android"
  // The server-side key from 2026-08-02 to 2026-09-24, when a project's name
  // became its identity (docs/2026-09-23-explicit-save.md). No longer
  // written; files from before still carry it, and it is dropped on load.
  projectId?: string
  // Set/updated on every successful "Deploy to Device" (deploy-dialog.tsx)
  // to the target device's own MQTT instanceId. Which project is on which
  // device is also kept server-side, by name (app/api/by-instance/). Undefined
  // until the project has been deployed at least once.
  boundInstanceId?: string
  // See DeviceDescriptionFile.needsPageIconsInSize's own comment - a device
  // opts into per-screen icons being baked into the export (e.g. for an
  // on-device screen-switch navigator), and says at what square pixel size.
  // Undefined = device doesn't want them, export omits page icons entirely.
  needsPageIconsInSize?: number
  // The device's scale (docs/2026-09-30-size-scale.md): pixels per
  // millimetre, and the typographies its DDF offers. Both absent on a device
  // whose DDF does not say them - such a project has no scale.
  pixelsPerMm?: number
  typographies?: Typography[]
  // Round or rectangular, from the DDF's screen.shape. Absent: rectangular.
  screenShape?: "rect" | "round"
  // false where the device animates nothing, from the DDF's screen.motion
  // (the PaperS3): an energy diagram is drawn still, the preview too.
  screenMotion?: boolean
  // The close button the device draws on an open popup, from the DDF's
  // screen.popupCloseRadius (lib/popup.ts popupCloseBadge). Absent: none.
  popupCloseRadius?: number
}

export interface Topic {
  id: string // Unique identifier for the topic
  topic: string // Topic name/path
  type: "numeric" | "text" | "json"
  examples: string[] // for "json": each example is a full JSON payload string, e.g. '{"temp":23,"humid":56}'
  // Only meaningful when type === "json". Each subtopic is a field pulled
  // out of this topic's JSON payload, selectable everywhere a regular
  // topic can be (TopicSelector renders these as this topic's children).
  // An object binds to one via the composite string "<topic>#<path>" -
  // properties.topic stays a single string everywhere else in the app;
  // only the resolution layer (lib/json-path.ts + lib/render-screen.ts's
  // getPreviewValueFromTopic) needs to know "#" splits topic from path.
  // "#" can't appear in a real MQTT topic name (reserved wildcard char),
  // so it's a collision-free separator.
  subtopics?: JsonSubtopic[]
  // What a mock host should answer when this topic receives a command
  // (2026-08-25). Test-only data, like `examples` beside it: no firmware
  // reads it, and like `examples` it travels in the device export anyway
  // rather than being stripped, because the HIL tooling reads the exported
  // project and a second, divergent copy is worse than a few unread bytes.
  //
  // Declared on the COMMAND topic, not on the state topic it changes. That
  // is where a mock subscribes, so it is where it looks; and one command
  // can move several states at once - an "all off" button is exactly that -
  // which is one entry here and would be several scattered declarations of
  // the same event on the other side.
  //
  // Only for what cannot be derived. A Switch already declares both halves
  // of its own round trip (topic/writeTopic plus each state's readValue/
  // writeValue), and hil/simulate-project.js derives that mapping rather
  // than asking for it here - writing it out twice would be a fact with two
  // homes and one future disagreement. What needs declaring is everything
  // whose consequence lives only in the real automation: a SoftwareButton's
  // send-mqtt action, and a hardware knob publishing "up"/"down" at a
  // brightness that no object in the project describes.
  mock?: MockRule[]
  // A topic the display keeps itself (docs/2026-10-13-local-topics.md):
  // a write sets its value there and is never published, and it is never
  // subscribed - each display has its own value. lib/local-topics.ts
  // answers whether a name is one. `initial` is its value when the display
  // starts; without one it has no value yet, as a topic before its first
  // message.
  local?: boolean
  initial?: string
  // A value the device supplies itself (device contract §2.18): read-only, and as little on the
  // broker as a local topic. lib/device-topics.ts.
  device?: boolean
}

// One command payload and what it does. `when` is matched against the
// received payload exactly (trimmed), the same comparison a Switch state's
// readValue uses - not a substring or a pattern, so "up" never accidentally
// matches "wakeup".
export interface MockRule {
  id: string
  when: string
  then: MockEffect[]
}

// One state topic changed by a rule. Two kinds, because a brightness needs
// both: "set" publishes a literal payload, "add" moves the topic's current
// value by a signed amount and clamps it - which is what a rotary encoder
// sending "up" actually means, and the reason a plain value table could
// never express it.
//
// Everything is a string, including the numbers: it is what MQTT carries,
// what a Switch's readValue/writeValue already are, and it keeps an empty
// input field distinguishable from a deliberate zero.
export interface MockEffect {
  id: string
  topic: string
  kind: "set" | "add"
  // "set": the payload to publish. "add": a signed number.
  value: string
  // "add" only, both optional. Without a lower bound an unknown topic
  // starts at 0; without an upper one it grows without limit.
  min?: string
  max?: string
}

export interface JsonSubtopic {
  id: string
  path: string // JSONPath shorthand member/index syntax into the JSON payload, e.g. "temp", "$.temp", "nested.temp", "readings[0].value" - see lib/json-path.ts
  label?: string // defaults to `path` when unset
  type: "numeric" | "text" // the type of the VALUE once extracted
}

export interface HardwareButton {
  // The adornment SVG's own element id (e.g. "button-10") - also exactly
  // what the device's firmware itself uses to key button actions in the
  // exported project.json, no separate mapping anywhere (2026-08-16, see
  // docs/device-contract.md §5). Every id^="button" element in the
  // adornment is a hardware button; there's no longer a device.json
  // hardwareButtons[] array declaring them separately.
  id: string
  name: string
}

export interface HardwareButtonAction {
  // "none" means "deliberately does nothing here" - distinct from a screen
  // having no entry for this button at all, which instead falls through to
  // its master (see lib/hardware-button-actions.ts's resolveButtonAction).
  // Never appears in an exported project.json - see that file's header
  // comment for why.
  type:
    | "next-screen"
    | "previous-screen"
    | "goto-screen"
    | "send-mqtt"
    // docs/2026-11-18-device-settings.md; was "goto-setup-mode", mapped on
    // open (lib/device-settings.ts).
    | "open-device-settings"
    | "device-action"
    | "adjust-level"
    | "open-popup"
    | "close-popup"
    | "goto-neighbour"
    // The screen's time range (docs/2026-10-16-charts.md decision 15,
    // lib/chart-range.ts): one step shorter or longer, by one range earlier
    // or later, or straight to a span.
    | "narrow-range"
    | "widen-range"
    | "move-range"
    | "set-range"
    | "none"
  // For goto-screen, and for open-popup: the popup screen it opens
  // (lib/popup.ts). close-popup takes nothing - it closes whatever is open.
  targetScreenId?: string
  mqttTopic?: string // For send-mqtt
  mqttMessage?: string // For send-mqtt; may hold placeholders (lib/button-values.ts)
  // For send-mqtt (lib/button-values.ts, tasks/ha-alarm-plan.md): a combined
  // topic that must be yes for the press to send anything, and a local topic
  // set empty after it sent.
  onlyWhen?: string
  clears?: string
  // For device-action: one of the ids the loaded device's DDF declares in
  // deviceActions[] (ProjectSettings.deviceActions). The designer never
  // interprets it - it only offers the ids the device named and writes the
  // chosen one straight through to the export, see lib/device-actions.ts.
  deviceActionId?: string
  // For adjust-level (lib/adjust-level.ts): the slider, dial or switcher one
  // press moves one step, and which way. The direction is explicit because a
  // device knows its buttons by id, not by side.
  targetObjectId?: string
  direction?: "up" | "down"
  // For goto-neighbour: the side of the screen the neighbour is on
  // (docs/2026-10-17-screen-graph.md decision 16, lib/screen-graph.ts).
  side?: ScreenEdge
  // For move-range: which way; for set-range: the span it sets.
  rangeDirection?: "earlier" | "later"
  range?: TimeRange
}

// Compact one-line summary of an action - used wherever a default/override
// action needs to be shown at a glance (hardware-button-action-fields.tsx's
// "overridden by" status, project-settings-dialog.tsx's adornment tooltip)
// without duplicating the same switch in both places.
export function describeHardwareButtonAction(action: HardwareButtonAction, screens: ProjectScreen[]): string {
  switch (action.type) {
    case "next-screen":
      return "Next screen"
    case "previous-screen":
      return "Previous screen"
    case "goto-screen":
      return `Go to "${screens.find((s) => s.id === action.targetScreenId)?.name ?? action.targetScreenId ?? "?"}"`
    case "send-mqtt":
      return `Send MQTT (${action.mqttTopic ?? ""})`
    case "open-device-settings":
      return "Open device settings"
    case "device-action":
      return action.deviceActionId ? describeDeviceAction(action.deviceActionId) : "Device action"
    case "adjust-level":
      return action.direction === "down" ? "Adjust a slider or dial (down)" : "Adjust a slider or dial (up)"
    case "open-popup":
      return `Open popup "${screens.find((s) => s.id === action.targetScreenId)?.name ?? "?"}"`
    case "close-popup":
      return "Close the popup"
    case "goto-neighbour":
      return describeNeighbourSide(action.side)
    case "narrow-range":
      return "Narrow the time range"
    case "widen-range":
      return "Widen the time range"
    case "move-range":
      return action.rangeDirection === "later" ? "Move the time range later" : "Move the time range earlier"
    case "set-range":
      return `Set the time range to ${RANGE_LABELS[action.range ?? "24h"]}`
    case "none":
      return "No action"
    default:
      return action.type
  }
}

// Utility functions for color extraction and recoloration
export interface ColorRecoloration {
  originalColor: string
  newColor: string
}

// How long a pressed prebuilt waits for icons still on their way before it
// comes without them (docs/2026-11-05-quick-blocks.md): they were asked for
// when the Prebuilt tab showed the tile, so this is the rare case.
const PREBUILT_ICON_WAIT_MS = 4000

// How late a value only screens out of view read reaches liveValues - the
// list of topic values beside the preview, and those screens once shown,
// which take in everything at once anyway (#58).
const LIVE_QUIET_MS = 500

export const extractColorsFromSVG = (svgContent: string): string[] => {

  let actualSvgContent = svgContent

  if (svgContent.startsWith("data:image/svg+xml;base64,")) {
    try {
      const base64Content = svgContent.replace("data:image/svg+xml;base64,", "")
      actualSvgContent = atob(base64Content)
    } catch (error) {
      console.error("[v0] Failed to decode base64 SVG:", error)
      return []
    }
  } else if (svgContent.startsWith("data:image/svg+xml,")) {
    // Handle URL-encoded SVG data URLs
    try {
      actualSvgContent = decodeURIComponent(svgContent.replace("data:image/svg+xml,", ""))
    } catch (error) {
      console.error("[v0] Failed to decode URL-encoded SVG:", error)
      return []
    }
  }

  const foundColors = new Set<string>()

  // Remove comments and normalize whitespace
  const cleanSvg = actualSvgContent.replace(/<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ")

  // 1. Find all hex colors (3 or 6 digits)
  const hexMatches = cleanSvg.match(/#[0-9a-fA-F]{3,6}/g)
  if (hexMatches) {
    hexMatches.forEach((color) => {
      // Normalize 3-digit hex to 6-digit
      let normalized = color.toLowerCase()
      if (normalized.length === 4) {
        normalized = `#${normalized[1]}${normalized[1]}${normalized[2]}${normalized[2]}${normalized[3]}${normalized[3]}`
      }
      foundColors.add(normalized)
    })
  }

  // 2. Find RGB/RGBA colors - Fixed regex pattern
  const rgbMatches = cleanSvg.match(/rgba?[^)]+/g)
  if (rgbMatches) {
    rgbMatches.forEach((color) => {
      foundColors.add(color.toLowerCase())
    })
  }

  // 3. Find named colors (common ones)
  const namedColorPattern =
    /\b(?:red|green|blue|yellow|orange|purple|pink|brown|gray|grey|white|black|cyan|magenta|lime|navy|teal|olive|maroon|silver|aqua|fuchsia|gold|coral|salmon|tan|beige|ivory|cream|khaki|crimson|indigo|violet|plum|orchid|rose|peach|apricot|amber|lemon|mint|jade|emerald|turquoise|azure|sky|steel|slate|charcoal|copper|bronze|brass|honey|caramel|vanilla|linen|snow)\b/gi
  const namedMatches = cleanSvg.match(namedColorPattern)
  if (namedMatches) {
    namedMatches.forEach((color) => foundColors.add(color.toLowerCase()))
  }

  // 4. Check fill and stroke attributes specifically
  const fillStrokePattern = /(?:fill|stroke)\s*[=:]\s*["']?([^"'\s;>]+)["']?/gi
  let match
  const fillStrokeMatches: string[] = []
  while ((match = fillStrokePattern.exec(cleanSvg)) !== null) {
    const color = match[1].toLowerCase().trim()
    fillStrokeMatches.push(color)
    // Skip transparent and none, but include currentColor as recolorable
    if (!color.match(/^(transparent|none)$/)) {
      foundColors.add(color)
    }
  }

  const colors = Array.from(foundColors).sort()
  return colors
}

export const applyColorRecolorations = (svgContent: string, recolorations: ColorRecoloration[]): string => {

  if (recolorations.length === 0) {
    return svgContent
  }

  let modifiedSvg = svgContent
  let totalReplacements = 0

  recolorations.forEach(({ originalColor, newColor }) => {
    if (originalColor === newColor) return // Skip if colors are the same

    const originalLower = originalColor.replace("#", "").toLowerCase()

    // Escape special regex characters
    const escapeRegex = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

    const replacements = [
      // Fill attributes with quotes
      {
        from: new RegExp(`fill\\s*=\\s*["']#${escapeRegex(originalLower)}["']`, "gi"),
        to: `fill="#${newColor}"`,
      },
      // Fill attributes without quotes
      {
        from: new RegExp(`fill\\s*=\\s*#${escapeRegex(originalLower)}(?=\\s|>|/)`, "gi"),
        to: `fill="#${newColor}"`,
      },
      // Stroke attributes with quotes
      {
        from: new RegExp(`stroke\\s*=\\s*["']#${escapeRegex(originalLower)}["']`, "gi"),
        to: `stroke="#${newColor}"`,
      },
      // Stroke attributes without quotes
      {
        from: new RegExp(`stroke\\s*=\\s*#${escapeRegex(originalLower)}(?=\\s|>|/)`, "gi"),
        to: `stroke="#${newColor}"`,
      },
      // CSS style attributes
      {
        from: new RegExp(`fill\\s*:\\s*#${escapeRegex(originalLower)}`, "gi"),
        to: `fill: #${newColor}`,
      },
      {
        from: new RegExp(`stroke\\s*:\\s*#${escapeRegex(originalLower)}`, "gi"),
        to: `stroke: #${newColor}`,
      },
    ]

    replacements.forEach(({ from, to }) => {
      const beforeLength = modifiedSvg.length
      const beforeMatches = modifiedSvg.match(from)
      modifiedSvg = modifiedSvg.replace(from, to)
      const afterMatches = modifiedSvg.match(from)

      if (beforeMatches && (!afterMatches || beforeMatches.length !== afterMatches.length)) {
        totalReplacements++
      }
    })
  })

  return modifiedSvg
}

// Which device a project is bound to is recorded by a deploy, not edited, so
// an undo keeps the current binding instead of restoring the one from the
// step (decided 2026-09-23, docs/2026-09-23-undo.md). Module-level so the
// history hook sees a stable function.
// What an undo step remembers besides the project: where the user was.
interface EditorView {
  screenId: string
  selection: string[]
}

// The project's name travels the same way since 2026-09-24: it is the name
// the project is saved under (docs/2026-09-23-explicit-save.md), a fact like
// the binding, so undoing past a save must not bring back an older name.
// A size step stays only while the object measures it (lib/size-scale.ts
// withHonestSteps); a project without a scale has no steps to keep.
function honest(objects: ScreenObject[], pixelsPerMm: number | undefined): ScreenObject[] {
  return pixelsPerMm ? withHonestSteps(objects, pixelsPerMm) : objects
}

function carryDeviceBinding(restored: Project, current: Project): Project {
  const sameBinding = restored.settings.boundInstanceId === current.settings.boundInstanceId
  if (sameBinding && restored.name === current.name) return restored
  return {
    ...restored,
    name: current.name,
    settings: sameBinding ? restored.settings : { ...restored.settings, boundInstanceId: current.settings.boundInstanceId },
  }
}

function createDefaultProject(): Project {
  return {
    name: "New Project",
    screenWidth: 400,
    screenHeight: 300,
    // Every project starts with a master screen, and its one regular screen
    // already linked to it - matches addScreen()'s own "new screens default
    // to the first existing master" convention (screens-panel.tsx), applied
    // from the very first screen a project ever has instead of leaving it
    // masterless until the user manually assigns one.
    screens: [
      {
        id: "master-1",
        name: "Master 1",
        objects: [],
        isMaster: true,
        // Every master has a theme, and its screens inherit it
        // (lib/themes.ts themeFor; user, 2026-09-24).
        themeId: DEFAULT_THEME_ID,
      },
      {
        id: "screen-1",
        name: "Screen 1",
        objects: [],
        masterScreenId: "master-1",
      },
    ],
    assets: [],
    fonts: [],
    hardwareButtons: [],
    snapGuides: [],
    settings: {
      // A project made here has the current form (lib/area-migration.ts):
      // what is docked on its screens is meant.
      formatVersion: FORMAT_VERSION,
      exportFormat: "esp32",
      gridSize: 20,
      snapTolerance: 8,
      snapGrid: '{"horizontal":[], "vertical":[]}',
      colorDepth: "24bit",
      decimalSeparator: DEFAULT_SEPARATORS.decimal,
      thousandsSeparator: DEFAULT_SEPARATORS.thousands,
    },
    topics: [
      {
        id: "topic_1",
        topic: "Freshwater/Level",
        type: "numeric",
        examples: ["0", "25", "50", "75", "100"],
      },
    ],
    nextId: 3,
  }
}

// initialName: the project to open on mount - the page at /projects/<name>.

// Migrated as every door a project comes in through does (migrateProject),
// and whether the screen menu went on the way (lib/screen-menu.ts) - the
// editor says so once, when it opens such a project.
function migrateOpened<P extends Project>(project: P): { project: P; menuGone: boolean } {
  const menuGone = usesScreenMenu(project)
  return { project: migrateProject(project), menuGone }
}

// A width or height given to a table - pulled at a handle, typed into
// Frame - is its own size (lib/snap-table.ts withTableSize).
function sizedAsTable(objects: ScreenObject[], id: string, updates: Partial<ScreenObject>, scale: LayoutScale): Partial<ScreenObject> {
  if (!("width" in updates) && !("height" in updates)) return updates
  const obj = findObjectById(objects, id)
  return obj && isSnapTable(obj) ? withTableSize(obj, updates, scale) : updates
}

// `next` with each table the edit gave room a fill column (lib/table-fill.ts),
// in the edit itself. Not across projects: one just opened is as it was saved.
function fillGiven(prev: Project, next: Project): Project {
  if (prev.name !== next.name) return next
  let changed = false
  const screens = next.screens.map((screen) => {
    const before = prev.screens.find((s) => s.id === screen.id)
    if (!before || before.objects === screen.objects) return screen
    const objects = withFillWhereGivenRoom(before.objects, screen.objects)
    if (objects === screen.objects) return screen
    changed = true
    return { ...screen, objects }
  })
  return changed ? { ...next, screens } : next
}

// `next` with its cards fitted to their content (lib/free-min-size.ts): one
// that ended with its content in `prev` follows it, smaller too; one too
// small for what it holds grows to it.
function cardsFitted(prev: Project, next: Project): Project {
  const scale = layoutScaleOf(next)
  return withCardsGrown(withCardsFollowing(prev, next, scale, layoutProject), scale, layoutProject)
}

// One empty list, so the context does not change with every render.
const NO_DEVICE_TOPICS: DeviceTopic[] = []
// The Prebuilt tab's group «This device», once switched on (lib/device-battery.ts).
const OWN_PREBUILTS = [{ entry: BATTERY_ENTRY, icon: BATTERY_ROW_ICON }]

export function ProjectEditor({ initialName }: { initialName?: string } = {}) {
  // Limit zoom to integer multiples (1x, 2x, 3x, 4x, 5x) for pixel-perfect rendering
  // This ensures all coordinate calculations are integers, preventing anti-aliasing blur
  const zoomLevels = [100, 200, 300, 400, 500]

  useEffect(() => {
    // Component mounted
    return () => {
      // Component unmounting
    }
  }, [])

  const [project, setProjectState] = useState<Project>(createDefaultProject)
  // Every change goes through here, so a group's box is its children's
  // bounding box again after any of them moved, grew or left, and a group
  // left empty is gone (lib/object-groups.ts) - without a single call site
  // having to remember. Same reference when there was nothing to fix, so
  // it costs no render and no undo step.
  // The screens a change cut off from the screen graph, for the toast below.
  const cutOffScreensRef = useRef<string[]>([])
  // While a button is held - a drag on the canvas, a handle, a slider in the
  // panel - cards are not grown or shrunk to their content: the canvas
  // commits on every move, and a card growing under a text dragged out of it
  // kept the pointer inside it. Once let go they are, compared with the
  // project as it was when the button went down (lib/free-min-size.ts).
  const gestureRef = useRef<{ held: boolean; before: Project | null }>({ held: false, before: null })
  const setProject = useCallback<Dispatch<SetStateAction<Project>>>((action) => {
    // Then the layout (lib/layout.ts): every container's children placed
    // again, with the same promise - nothing moved, same reference. And the
    // screen graph mended (lib/screen-graph.ts): a screen docked on one that
    // left it - deleted, hidden, made a popup or a master - becomes hidden.
    setProjectState((prev) => {
      const laid = layoutProject(fillGiven(prev, normalizeProjectGroups(typeof action === "function" ? action(prev) : action)))
      // And a card too small for what it holds grows to it - after an edit,
      // and a project just opened as well (lib/free-min-size.ts).
      // One that ended with its content follows it, smaller too.
      const gesture = gestureRef.current
      if (gesture.held && !gesture.before) gesture.before = prev
      const next = gesture.held ? laid : cardsFitted(prev, laid)
      const mended = withGraphMended(next.screens)
      if (mended.hidden.length === 0) return next
      cutOffScreensRef.current = mended.hidden.map((s) => s.name)
      return { ...next, screens: mended.screens }
    })
  }, [])

  // The button held and let go (gestureRef above): on letting go, after the
  // canvas has committed what the release does, the cards are fitted - in
  // the gesture's undo step, which stays open a moment after it
  // (hooks/use-project-history.ts).
  useEffect(() => {
    const down = () => {
      gestureRef.current = { held: true, before: null }
    }
    const up = () => {
      const { held, before } = gestureRef.current
      gestureRef.current = { held: false, before: null }
      if (!held || !before) return
      // After the canvas's own mouseup has committed what the release does.
      setTimeout(() => setProjectState((prev) => cardsFitted(before, prev)), 0)
    }
    window.addEventListener("pointerdown", down, true)
    window.addEventListener("pointerup", up, true)
    window.addEventListener("pointercancel", up, true)
    return () => {
      window.removeEventListener("pointerdown", down, true)
      window.removeEventListener("pointerup", up, true)
      window.removeEventListener("pointercancel", up, true)
    }
  }, [setProject])

  // A TTF font the layout measured wide until it had loaded is there now:
  // laid out again with its real widths (lib/size-scale.ts).
  useEffect(() => {
    const relayout = () => setProjectState((prev) => { const laid = layoutProject(prev); return withCardsGrown(laid, layoutScaleOf(laid), layoutProject) })
    window.addEventListener(TTF_FONT_LOADED_EVENT, relayout)
    // A device's font loaded from its description, not by the registry.
    document.fonts.addEventListener("loadingdone", relayout)
    return () => {
      window.removeEventListener(TTF_FONT_LOADED_EVENT, relayout)
      document.fonts.removeEventListener("loadingdone", relayout)
    }
  }, [])

  const [currentScreenId, setCurrentScreenId] = useState("screen-1")
  const [selectedObjectIds, setSelectedObjectIds] = useState<string[]>([])
  // The container whose children the canvas is working on - a switcher's
  // panel, opened from its tab strip, or a group, entered with a double
  // click (lib/object-groups.ts). null = the screen's own objects. Transient
  // UI state, not part of the project data: while set, the canvas hit-tests
  // and creates inside that container only, and a switcher on the way to it
  // shows the panel it is in regardless of its condition. Left again
  // whenever selection moves to something the container does not hold (see
  // clearEditingUnlessRelated below) - matches the earlier design
  // for panels: "sobald ich den tab deaktiviere, wird nur der aktivierte tab
  // (bestimmt durch den ersten Testwert) angezeigt".
  const [editingContainerId, setEditingContainerId] = useState<string | null>(null)

  // Every setProject below is an edit and so an undo step, with three kinds
  // of exception, each named where it happens: a load, new project or
  // restore goes through history.replace() and clears history; the deploy's
  // device binding goes through history.amend() and is no step. The Project
  // Settings dialog and the screens panel get plain setProject - what they
  // write is the user's edit.
  //
  // Each step also remembers the screen and selection it was made with, and
  // undo brings them back (applyRestoredView).
  const historyView = useMemo<EditorView>(
    () => ({ screenId: currentScreenId, selection: selectedObjectIds }),
    [currentScreenId, selectedObjectIds],
  )
  const history = useProjectHistory(project, setProject, historyView, carryDeviceBinding)

  // Undo and redo land on the screen the step was made on, with its
  // selection. Ids that are not on that screen any more are dropped - a
  // guard, not the expected case. The screen falls back to the first one,
  // because currentScreen is looked up with a non-null assertion and a
  // restore can remove the screen being shown (undoing "Add screen").
  const applyRestoredView = useCallback((entry: HistoryEntry<Project, EditorView> | null) => {
    if (!entry) return
    const screen = entry.project.screens.find((s) => s.id === entry.view.screenId) ?? entry.project.screens[0]
    setCurrentScreenId(screen.id)
    setSelectedObjectIds(entry.view.selection.filter((id) => findObjectById(screen.objects, id)))
    setEditingContainerId((id) => (id && findObjectById(screen.objects, id) ? id : null))
  }, [])

  // "Ctrl+" or, on a Mac, "⌘" for the undo/redo tooltips. Set after mount:
  // the server render cannot know the platform, and guessing would make the
  // first client render disagree with it.
  const [shortcutPrefix, setShortcutPrefix] = useState("Ctrl+")
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcutPrefix("⌘")
  }, [])

  // The toolbar buttons; the keys call the same pair in handleKeyDown.
  const handleUndo = useCallback(() => applyRestoredView(history.undo()), [applyRestoredView, history.undo])
  const handleRedo = useCallback(() => applyRestoredView(history.redo()), [applyRestoredView, history.redo])

  // A Version History restore is another project as far as history goes -
  // cleared, not undone across. It stays on the current screen if the
  // version has it, and otherwise moves off it for the same reason as undo:
  // before this, a version without the screen being shown crashed the page.
  const restoreVersion = useCallback(
    (snapshot: Project) => {
      // A version saved before a migration (a type rename, colours becoming
      // roles) comes in through this door too, so it goes through the same
      // migration as a file import - it used to skip it.
      void withCurrentFonts(migrateProject(structuredClone(snapshot))).then((restored) => {
        history.replace(restored)
        applyRestoredView({ project: restored, view: { screenId: currentScreenId, selection: [] } })
      })
    },
    [history.replace, applyRestoredView, currentScreenId],
  )

  const [canvasZoom, setCanvasZoom] = useState(1) // Start at 100% (1x)
  const [canvasOffset, setCanvasOffset] = useState({ x: 0, y: 0 })
  // Whether the device mockup is drawn over the screen content (bottom-bar
  // toggle). On by default, i.e. unchanged behavior. Turning it off exposes
  // the bare framebuffer - notably the corners a round device physically
  // can't show, which the adornment's own off-screen covers otherwise hide
  // (see hooks/use-adornment-image.ts). A view preference, not project data,
  // so it lives in localStorage rather than in the project.
  const [showAdornment, setShowAdornment] = useState(true)
  const [listening, setListening] = useListening()
  const listenState = useHeardTopics().state
  useEffect(() => {
    setShowAdornment(window.localStorage.getItem("schaltli.showAdornment") !== "false")
  }, [])
  // Right panel (Objects/Property/Topic-values) width, resizable by
  // dragging its left edge - see the handle rendered just before it below.
  // Default was previously a fixed w-80 (320px); 480 is that same value
  // 50% wider, per request (2026-08-14).
  const RIGHT_PANEL_MIN_WIDTH = 280
  const RIGHT_PANEL_MAX_WIDTH = 900
  const [rightPanelWidth, setRightPanelWidth] = useState(480)
  const [isResizingRightPanel, setIsResizingRightPanel] = useState(false)

  useEffect(() => {
    if (!isResizingRightPanel) return
    // Text-selection during the drag isn't limited to the panel itself -
    // the pointer crosses the canvas and everything else on the way there
    // too - so suppress it document-wide for the duration, not just on the
    // panel's own element.
    const previousUserSelect = document.body.style.userSelect
    document.body.style.userSelect = "none"
    const handleMouseMove = (e: MouseEvent) => {
      // Panel sits to the right of the pointer while dragging its left
      // edge, so width shrinks as the pointer moves right and vice versa -
      // distance from the viewport's right edge is exactly the new width.
      const newWidth = window.innerWidth - e.clientX
      setRightPanelWidth(Math.min(RIGHT_PANEL_MAX_WIDTH, Math.max(RIGHT_PANEL_MIN_WIDTH, newWidth)))
    }
    const handleMouseUp = () => setIsResizingRightPanel(false)
    window.addEventListener("mousemove", handleMouseMove)
    window.addEventListener("mouseup", handleMouseUp)
    return () => {
      document.body.style.userSelect = previousUserSelect
      window.removeEventListener("mousemove", handleMouseMove)
      window.removeEventListener("mouseup", handleMouseUp)
    }
  }, [isResizingRightPanel])
  const [activeTool, setActiveTool] = useState<"select" | ObjectType | "background" | "baustein" | "card">("select")
  // A tool's tile pressed in the ribbon and not let go (docs/2026-11-05-quick-blocks.md,
  // decision 7): the canvas begins its carry when the pointer comes onto it
  // with the button held. Over once the button is let go anywhere.
  const [ribbonPress, setRibbonPress] = useState(false)
  useEffect(() => {
    if (!ribbonPress) return
    const up = () => setRibbonPress(false)
    window.addEventListener("mouseup", up)
    return () => window.removeEventListener("mouseup", up)
  }, [ribbonPress])
  const pressTool = useCallback((tool: typeof activeTool) => {
    setActiveTool(tool)
    setRibbonPress(true)
  }, [])
  const ribbonCarryBegun = useCallback(() => setRibbonPress(false), [])
  // What a row of the object tree carries while it is dragged
  // (docs/2026-11-07-tree-carry-and-merge.md): the canvas shows where it
  // goes when the pointer comes onto it. Null: nothing carried from there.
  const [treeCarry, setTreeCarry] = useState<string[] | null>(null)
  // The building-block tool (lib/bausteine.ts): armed with the catalog entry
  // whose tile on the Prebuilt tab was pressed, its default options and the
  // values its topics hold; carried and let go, it places it. Null: no
  // block in flight.
  const [armedBlock, setArmedBlock] = useState<{
    entry: CatalogEntry
    values: Record<string, string>
    options: BausteinOptions
  } | null>(null)
  const [showIconSelector, setShowIconSelector] = useState(false)
  const [iconClickPosition, setIconClickPosition] = useState<{ x: number; y: number } | null>(null)
  const [iconSelectorContext, setIconSelectorContext] = useState<IconSelectorContext | null>(null)
  const [projectSettingsTab, setProjectSettingsTab] = useState<string>("")
  const [showProjectSettings, setShowProjectSettings] = useState<boolean>(false)
  const [showMqttDiscovery, setShowMqttDiscovery] = useState(false)
  // «Listen to Broker» pointing to the devices that announced themselves
  // opens the palette on Prebuilt (docs/2026-11-06-palette.md).
  const [paletteRequest, setPaletteRequest] = useState<{ tab: PaletteTab; at: number } | null>(null)
  useEffect(() => {
    const open = () => setPaletteRequest({ tab: "prebuilt", at: Date.now() })
    window.addEventListener(OPEN_BLOCK_MENU_EVENT, open)
    return () => window.removeEventListener(OPEN_BLOCK_MENU_EVENT, open)
  }, [])
  const [deviceGateError, setDeviceGateError] = useState<string | null>(null)
  // Set when a project's referenced device isn't available on this instance
  // but was opened anyway using the data embedded in the project file.
  const [deviceStaleWarning, setDeviceStaleWarning] = useState<string | null>(null)
  const { toast } = useToast()

  // A newer description of the project's device than the one it was made
  // with - after an update of the designer, the firmware or the app: offered
  // in a bar above the canvas for as long as the project has the older one,
  // with what it brings (lib/device-upgrade.ts, 2026-11-21). Looked for again
  // when the project's device changes, when Settings closes (its scan may
  // have brought one in), when the window gets the focus back and once a
  // minute (a deploy may have).
  const [deviceUpgrade, setDeviceUpgrade] = useState<DeviceUpgrade | null>(null)
  const [deviceUpgrading, setDeviceUpgrading] = useState(false)
  const upgradeSettingsRef = useRef(project.settings)
  upgradeSettingsRef.current = project.settings
  useEffect(() => {
    let cancelled = false
    const look = () => {
      listDeviceDescriptionFiles()
        .then((entries) => {
          if (!cancelled) setDeviceUpgrade(findDeviceUpgrade(upgradeSettingsRef.current, entries))
        })
        .catch(() => {
          // No list (the demo, a server gone for a moment): nothing offered.
        })
    }
    look()
    window.addEventListener("focus", look)
    const timer = setInterval(look, 60_000)
    return () => {
      cancelled = true
      window.removeEventListener("focus", look)
      clearInterval(timer)
    }
  }, [project.settings.deviceId, project.settings.ddfHash, showProjectSettings])

  // The bar's Update device: the move Settings › Device makes. Undoable,
  // and the project shows as changed until saved.
  const applyDeviceUpgrade = async (upgrade: DeviceUpgrade) => {
    setDeviceUpgrading(true)
    try {
      const fields = await loadDeviceDescriptionByPath(upgrade.path)
      const moved = projectOnDevice(project, fields)
      setProject(moved.project)
      setDeviceUpgrade(null)
      toast({
        title: "Device updated",
        description: `"${fields.deviceName}" is up to date. Save to keep the change.`,
      })
    } catch (error) {
      toast({
        title: "Could not update the device",
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      })
    } finally {
      setDeviceUpgrading(false)
    }
  }

  // Said once, after the change that cut them off (setProject above).
  useEffect(() => {
    const names = cutOffScreensRef.current
    if (names.length === 0) return
    cutOffScreensRef.current = []
    toast({
      title: names.length === 1 ? "A screen is hidden now" : `${names.length} screens are hidden now`,
      description: `${names.map((n) => `"${n}"`).join(", ")}: the screen ${names.length === 1 ? "it was" : "they were"} docked on left the screen graph.`,
    })
  }, [project.screens, toast])

  // Explicit saving (docs/2026-09-23-explicit-save.md). Taking the saved name
  // is no edit, so it goes in through history.amend like the deploy binding.
  // Every load below that brings in a project from outside calls
  // save.markUnnamed(), so a Ctrl+S never writes it into the project before.
  const projectOpen = !!project.settings.deviceId
  const save = useProjectSave(project, history.amend, projectOpen)

  // The demo (hooks/use-demo-mode.ts): null until the server has said.
  const demo = useDemoMode()
  // What the demo says to Save, Deploy and Version History, and counts.
  const demoRefuses = useCallback(
    (what: keyof typeof DEMO_REFUSES) => {
      trackDemo("refused", what)
      toast(demoRefusalToast(DEMO_REFUSES[what]))
    },
    [toast],
  )

  // The draft in the browser (lib/project-draft.ts): the key it is kept
  // under - the saved name, or for a project without one a random key made
  // when it was loaded. The demo keeps none: nothing is saved there, and a
  // draft from an earlier visit would open in place of the start project as
  // it is now (2026-10-10).
  const [untitledDraftKey, setUntitledDraftKey] = useState(newUntitledDraftKey)
  const draftKey = save.savedName !== null ? draftKeyForName(save.savedName) : untitledDraftKey
  // Which Save dialog is open: the first save of an unnamed project, or a
  // Save As (any time, under a new or an existing name).
  const [saveDialog, setSaveDialog] = useState<"save" | "saveAs" | null>(null)
  // Whoever waits for the Save dialog to end (requestSave): what it saved,
  // or null when it was cancelled.
  const saveDialogDoneRef = useRef<((saved: SaveResult<Project> | null) => void) | null>(null)
  const finishSaveDialog = useCallback((saved: SaveResult<Project> | null) => {
    saveDialogDoneRef.current?.(saved)
    saveDialogDoneRef.current = null
  }, [])
  const handleSaveAs = useCallback(() => setSaveDialog("saveAs"), [])
  // File > Save as Template (lib/templates.ts).
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false)

  // Saves the open project: a version under its name, or - never saved yet -
  // through the Save dialog. Resolves to what was saved, or null if nothing
  // was (cancelled, or failed - which says so in a toast).
  const requestSave = useCallback(async (): Promise<SaveResult<Project> | null> => {
    if (save.savedName === null) {
      return new Promise((resolve) => {
        saveDialogDoneRef.current = resolve
        setSaveDialog("save")
      })
    }
    try {
      return await save.saveVersion()
    } catch (error) {
      toast({
        title: "Could not save",
        description: error instanceof Error ? error.message : "Saving failed",
        variant: "destructive",
      })
      return null
    }
  }, [save.savedName, save.saveVersion, toast])
  const handleSave = useCallback(() => void requestSave(), [requestSave])

  // Deploy saves first (docs/2026-09-23-explicit-save.md): what is on a
  // device is always on the server. A saved, unchanged project is not saved
  // again - the deploy marks the version it already is.
  const saveBeforeDeploy = useCallback(async (): Promise<SaveResult<Project> | null> => {
    if (save.savedName !== null && save.savedVersionId !== null && !save.unsaved) {
      return { name: save.savedName, versionId: save.savedVersionId, project }
    }
    return requestSave()
  }, [save.savedName, save.savedVersionId, save.unsaved, project, requestSave])

  // Before the open project is left inside the designer (New Project,
  // Upload Project, opening another): nothing to ask when it is saved,
  // otherwise «Save changes to "…"?». Resolves to whether to carry on.
  const [leavePromptOpen, setLeavePromptOpen] = useState(false)
  const leaveChoiceRef = useRef<((choice: LeaveChoice) => void) | null>(null)
  const confirmLeave = useCallback(async (): Promise<boolean> => {
    if (!projectOpen || !save.unsaved) return true
    const choice = await new Promise<LeaveChoice>((resolve) => {
      leaveChoiceRef.current = resolve
      setLeavePromptOpen(true)
    })
    setLeavePromptOpen(false)
    if (choice === "cancel") return false
    if (choice === "discard") {
      await deleteDraft(draftKey)
      return true
    }
    return (await requestSave()) !== null
  }, [projectOpen, save.unsaved, requestSave, draftKey])

  // Kept while there are unsaved changes, at most once a second - also
  // while editing without a pause (a trailing debounce would never write
  // then). Gone once saved, or undone back to the saved state.
  const lastDraftWriteRef = useRef(0)
  useEffect(() => {
    if (!projectOpen || demo !== false) return
    if (!save.unsaved) {
      void deleteDraft(draftKey)
      return
    }
    const wait = Math.max(0, 1000 - (Date.now() - lastDraftWriteRef.current))
    const timer = setTimeout(() => {
      lastDraftWriteRef.current = Date.now()
      void putDraft({
        key: draftKey,
        name: save.savedName,
        deviceName: project.settings.deviceName ?? null,
        updatedAt: new Date().toISOString(),
        project,
      })
    }, wait)
    return () => clearTimeout(timer)
  }, [projectOpen, demo, save.unsaved, save.savedName, draftKey, project])

  // A draft under a key the open project no longer has goes: after a first
  // save (untitled -> named), a rename, or leaving a project - which asked
  // first, so it was saved or discarded.
  const previousDraftKeyRef = useRef<string | null>(null)
  useEffect(() => {
    if (!projectOpen) return
    const previous = previousDraftKeyRef.current
    if (previous !== null && previous !== draftKey) void deleteDraft(previous)
    previousDraftKeyRef.current = draftKey
  }, [projectOpen, draftKey])

  // No autosave (removed 2026-09-24, docs/2026-09-23-explicit-save.md):
  // nothing writes to the server while editing. Saving is explicit, see
  // useProjectSave below.
  const [clipboard, setClipboard] = useState<ScreenObject[]>([]) // Added clipboard state for copy/paste functionality
  // This tab's copies on the system's clipboard carry it, so a paste can
  // tell its own copy from one made elsewhere (lib/clipboard-transfer.ts).
  const clipboardToken = useRef(Math.random().toString(36).slice(2))
  // The text the last copy of objects put up, for the browser's own copy
  // event that follows Ctrl+C (see the copy listener below).
  const lastCopyText = useRef<{ text: string; at: number } | null>(null)
  // The hardware button last clicked in the device's frame, and a key that
  // changes with every click: the screen's panel brings that button's row
  // into view (screen-properties.tsx). It used to open a panel of its own.
  const [focusedHardwareButton, setFocusedHardwareButton] = useState<{ id: string; key: number } | null>(null)
  // The object just put on the screen, until its panel has put the focus on
  // the field it is filled in through - a Text's text, say, selected, so it is
  // typed over and Enter finishes it (the user, 2026-10-07).
  const [justCreatedId, setJustCreatedId] = useState<string | null>(null)

  // Preview mode: buttons become functional (next/previous/goto-screen,
  // send-mqtt) and the right panel switches from editing properties to
  // simulating incoming topic values - see handlePreviewButtonAction and
  // TopicValuesPanel. previewScreenId is a separate navigation cursor from
  // currentScreenId on purpose: pressing a "next screen" button while
  // previewing must not change which screen you're actually editing, the
  // same way the firmware's own currentScreenIndex_ is independent of
  // whatever the designer has open. previewTopicValues is a runtime-only
  // override (never written back into project.topics / never exported) -
  // it simulates "a message just arrived on this topic" when the preview is
  // not live (see the live preview below).
  const [isPreviewMode, setIsPreviewMode] = useState(false)
  // «Manage Screens» open in place of the canvas and the properties
  // (components/manage-screens/manage-screens.tsx).
  const [manageScreensOpen, setManageScreensOpen] = useState(false)
  // Which variant of the themes the canvas and the thumbnails show. View
  // state, like the zoom: not saved in the project and not an undo step
  // (docs/2026-09-24-themes-model.md, criterion 4).
  const [themeVariant, setThemeVariant] = useState<Variant>("light")
  const [previewScreenId, setPreviewScreenId] = useState<string | null>(null)
  // The popup open in the preview, over previewScreenId (lib/popup.ts) - one
  // at a time, as on a device.
  const [previewPopupId, setPreviewPopupId] = useState<string | null>(null)
  const [previewTopicValues, setPreviewTopicValues] = useState<Record<string, string>>({})
  // The values of the project's local topics (docs/2026-10-13-local-topics.md):
  // the preview's own, as a display's are, in Simulation and Live alike. A
  // write sets one here and goes nowhere else; entering the preview starts
  // each at its `initial` again, as a display does when it starts.
  const [localValues, setLocalValues] = useState<Record<string, string>>({})

  // Live preview (docs/2026-09-15-live-data.md, decision 5). Entering preview
  // connects to the broker the way the Deploy dialog does and, once it
  // answers, shows what arrives on the project's topics - nothing where
  // nothing has (decision 6) - and publishes a tap for real. No broker, or
  // Simulation chosen: examples and the mock engine, as before.
  //
  // While connecting it already counts as live and shows no values: showing
  // the examples first would flash a full bar that then empties.
  //
  // liveGenRef tells a connection's late events apart from the current one's:
  // a client ended by switching away still reports its close, and that must
  // not mark the next connection as lost.
  const previewMqtt = useMqttConnection("schaltli-preview")
  const [previewSource, setPreviewSource] = useState<"live" | "simulation">("simulation")
  const [liveStatus, setLiveStatus] = useState<"idle" | "connecting" | "live" | "unavailable" | "lost">("idle")
  const [liveValues, setLiveValues] = useState<Record<string, string>>({})
  // Each screen's time range while the preview runs (lib/chart-range.ts,
  // tasks/charts-actions-plan.md decision 4): opened at its Time range,
  // changed by the range actions and a drag, forgotten when the preview ends.
  const [rangeViews, setRangeViews] = useState<Record<string, RangeView>>({})
  useEffect(() => {
    if (!isPreviewMode) setRangeViews({})
  }, [isPreviewMode])
  const liveGenRef = useRef(0)
  // A level being set by the mouse: what it was dragged to, and what its read
  // topic said when the drag began (docs/2026-09-17-settable-level.md,
  // decision 6c). What a finger asked for is kept HERE, apart from the values
  // the broker delivered, and drawn as the marker - never as the fill. Keyed
  // by the topic the request was about (the setpoint topic where there is one,
  // else the read topic), exactly as the firmware keys its own, and dropped as
  // soon as a message arrives on that topic (2026-09-18: the preview still
  // moved the fill here long after the devices had stopped). A Switch's
  // request also goes after SWITCH_AWAIT_MS without an answer, as on the
  // devices: a bridge publishes only changes, so a command the installation
  // did not take is never answered, and the asked segment pulsed for good.
  //
  // A level's request ends differently since 2026-09-27, as on the devices:
  // while the mouse is held (holding) no answer ends it - the hand is still
  // asking - and after the release only the answer to the value it was
  // released on does, or LEVEL_AWAIT_MS without one. The answers to the values
  // a drag passed through are still on their way then, and each used to end
  // the request and be drawn: the marker went back and forth after the hand
  // had stopped. A Switch's request still ends on any new answer.
  const [askedValues, setAskedValues] = useState<Record<string, AskedValue>>({})
  // Last publish per command topic, for the coalescing (decision 3): 100 ms,
  // ten a second, as on the devices - 250 ms read as a lamp behind the hand.
  const lastLevelPublishRef = useRef<Map<string, number>>(new Map())
  const { connect: connectPreviewMqtt, disconnect: disconnectPreviewMqtt } = previewMqtt

  // Every value the broker has given, current to the message - liveValues is
  // what was last drawn from it (#58): values only screens out of view read
  // reach liveValues within LIVE_QUIET_MS, without a redraw of their own, and
  // all of them the moment the view changes. heardTopicsRef is what the view
  // reads (previewHeardTopics), set further down once the view is known.
  const liveAllRef = useRef<Record<string, string>>({})
  const heardTopicsRef = useRef<Set<string>>(new Set())
  const quietTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const stopLive = useCallback(() => {
    liveGenRef.current++
    disconnectPreviewMqtt()
    if (quietTimerRef.current) clearTimeout(quietTimerRef.current)
    quietTimerRef.current = null
    liveAllRef.current = {}
    setLiveValues({})
    setAskedValues({})
    setLiveStatus("idle")
  }, [disconnectPreviewMqtt])

  const startLive = useCallback(() => {
    const gen = ++liveGenRef.current
    disconnectPreviewMqtt()
    liveAllRef.current = {}
    setLiveValues({})
    setPreviewSource("live")
    setLiveStatus("connecting")
    connectPreviewMqtt()
      .then((client) => {
        if (gen !== liveGenRef.current) {
          client.end(true)
          return
        }
        // What arrives is collected and taken in once per frame (#58): a
        // render per message was what stalled the preview of a large
        // project on a slow browser - thirty values a second, each redrawing
        // everything. Per topic the last value of the frame wins; an asked
        // value is checked against each one in order, as before.
        let pending: [string, string][] = []
        let frame = 0
        const takeIn = () => {
          frame = 0
          const arrived = pending
          pending = []
          if (gen !== liveGenRef.current || arrived.length === 0) return
          const all = liveAllRef.current
          let seen = false
          let quiet = false
          for (const [topic, value] of arrived) {
            if (all[topic] === value) continue
            all[topic] = value
            if (heardTopicsRef.current.has(topic)) seen = true
            else quiet = true
          }
          if (seen) {
            if (quietTimerRef.current) clearTimeout(quietTimerRef.current)
            quietTimerRef.current = null
            setLiveValues({ ...all })
          } else if (quiet && !quietTimerRef.current) {
            quietTimerRef.current = setTimeout(() => {
              quietTimerRef.current = null
              if (gen === liveGenRef.current) setLiveValues({ ...liveAllRef.current })
            }, LIVE_QUIET_MS)
          }
          // The installation has spoken about a topic a finger set: its word
          // wins from here, whether it confirms the value or disagrees with
          // it. A repeat of what was already there is not an answer.
          const now = Date.now()
          setAskedValues((prev) => {
            let next = prev
            for (const [topic, value] of arrived) {
              const held = next[topic]
              if (!held || !askedValueAnswered(held, value, now)) continue
              if (next === prev) next = { ...prev }
              delete next[topic]
            }
            return next
          })
        }
        client.on("message", (topic, payload) => {
          if (gen !== liveGenRef.current) return
          // A real topic under a local topic's name does not reach the
          // display (docs/2026-10-13-local-topics.md, decision 4).
          if (isLocalTopic(project.topics, topic)) return
          pending.push([topic, payload.toString()])
          if (!frame) frame = requestAnimationFrame(takeIn)
        })
        client.on("close", () => {
          if (gen === liveGenRef.current) setLiveStatus("lost")
        })
        // And light or dark, which a colour device follows whatever its
        // screens read.
        // And the history the charts draw, with the recorder that lays it
        // (lib/chart-preview.ts).
        const topics = [...new Set([...projectSubscriptionTopics(project), THEME_STATE_TOPIC, ...historySubscriptions(project.screens)])]
        client.subscribe(topics, { qos: 0 })
        setLiveStatus("live")
      })
      .catch(() => {
        if (gen !== liveGenRef.current) return
        setPreviewSource("simulation")
        setLiveStatus("unavailable")
      })
  }, [connectPreviewMqtt, disconnectPreviewMqtt, project])

  // Another broker chosen while the preview is live, or was meant to be
  // (#39): it goes live on that one. Until 2026-10-16 it stayed on the old
  // broker until Live was pressed again.
  const listenGeneration = useListenGeneration()
  const followedGenerationRef = useRef(listenGeneration)
  useEffect(() => {
    if (listenGeneration === followedGenerationRef.current) return
    followedGenerationRef.current = listenGeneration
    if (isPreviewMode && liveStatus !== "idle") startLive()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listenGeneration])

  const choosePreviewSource = useCallback(
    (source: "live" | "simulation") => {
      if (source === "live") {
        startLive()
      } else {
        stopLive()
        setPreviewSource("simulation")
      }
    },
    [startLive, stopLive],
  )

  const enterPreviewMode = useCallback(() => {
    // A popup being edited is previewed open, over the first main screen.
    const editing = project.screens.find((s) => s.id === currentScreenId)
    if (isPopup(editing)) {
      setPreviewScreenId(firstScreenToOpen(project.screens)?.id ?? currentScreenId)
      setPreviewPopupId(currentScreenId)
    } else {
      setPreviewScreenId(currentScreenId)
      setPreviewPopupId(null)
    }
    setPreviewTopicValues({})
    setLocalValues(localInitialValues(project.topics))
    startLive()
    // Clear every editing-only UI state that would otherwise be stranded
    // on screen once the property panel (which normally owns closing them)
    // is swapped out for the Topic Values panel.
    setFocusedHardwareButton(null)
    setSelectedObjectIds([])
    setEditingContainerId(null)
    setIsPreviewMode(true)
  }, [currentScreenId, startLive, project.screens])

  const exitPreviewMode = useCallback(() => {
    stopLive()
    setIsPreviewMode(false)
  }, [stopLive])

  // Runs a HardwareButtonAction the same way the firmware's own
  // Application::dispatchButtonAction does - a SoftwareButton click or a
  // hardware-button-overlay click in preview mode both funnel through this
  // (see Canvas's previewMode prop). In the simulation send-mqtt stays
  // local and applies the message to previewTopicValues as if it had just
  // arrived; in the live preview it is published for real (see
  // handlePreviewPublish). A toast surfaces what happened either way,
  // since a send-mqtt to a topic nothing on screen displays would
  // otherwise look like the button did nothing at all.
  // The mock engine for whatever project is currently open - including
  // unsaved edits, which is the whole point of running it here rather than
  // over an exported file: change a rule, tap, see it.
  const mockEngine = useMemo(() => buildMockEngine(project), [project])

  // Everything a preview publishes goes through here: a SoftwareButton's
  // send-mqtt action and a Switch tap alike.
  //
  // Until 2026-08-25 the button action wrote its payload straight into
  // previewTopicValues under the *command* topic, which no object on screen
  // reads - hence the toast, which existed because otherwise "the button did
  // nothing at all". A Switch tap did not exist. Both were the same missing
  // piece: the command-to-state loop, which on a device is Node-RED's job
  // and here is lib/mock-engine.js's.
  //
  // The command value is still recorded. On a real broker it would be
  // observable too, and an object bound to a command topic should see it.
  // What is new is the answer that follows.
  const handlePreviewPublish = useCallback(
    (topic: string, payload: string) => {
      trackDemo("tap", `${topic.replace(/^schaltli\/cmnd\//, "")}=${payload}`)
      // The device's own value is only read: no picker offers it as a
      // destination, a project written elsewhere may still have it as one.
      if (isDeviceTopic(project.topics, topic)) {
        toast({ title: "→ Nothing", description: `${topic} is the device's own value - it can only be read` })
        return
      }
      // A local topic is the display's own: the write is its value at once,
      // and nothing goes to a broker or the mock engine, Live or not.
      if (isLocalTopic(project.topics, topic)) {
        setLocalValues((prev) => ({ ...prev, [splitTopicPath(topic).topic]: payload }))
        toast({ title: "→ Local", description: `${topic} = ${payload} - kept on this display, not published` })
        return
      }
      // The navigator's light/dark switch turns the preview's own view too,
      // as the Dark switch below does: without a bridge on the broker
      // nothing would answer, and the click did nothing (2026-10-11). A
      // bridge's answer on THEME_STATE_TOPIC still wins (shownVariant).
      const asked = variantFromTopic(payload)
      if (topic === THEME_COMMAND_TOPIC && asked) setThemeVariant(asked)
      // Live, a tap is what it is on a device: a publish, answered - or not -
      // by whatever listens on the broker. The mock engine stays out of it;
      // an answer it made up would look exactly like the van's.
      if (previewSource === "live") {
        const client = previewMqtt.clientRef.current
        if (liveStatus === "live" && client) {
          client.publish(topic, payload, { qos: 0, retain: false })
          toast({ title: "→ Published", description: `${topic} = ${payload}` })
        } else {
          toast({
            title: "Not published",
            description: `No connection to the broker - ${topic} = ${payload} went nowhere`,
            variant: "destructive",
          })
        }
        return
      }
      const answers = mockEngine.respond(topic, payload, previewTopicValues)
      setPreviewTopicValues((prev) => {
        const next = { ...prev, [topic]: payload }
        for (const answer of answers) next[answer.topic] = answer.value
        return next
      })
      if (answers.length > 0) {
        toast({
          title: "→ Published, and answered",
          description: `${topic} = ${payload} → ${answers.map((a) => `${a.topic} = ${a.value}`).join(", ")}`,
        })
      } else {
        // Nothing answers this, and saying so is the point: on a device the
        // consequence lives in the real automation, and here it has to be
        // declared as a Mock Response on the command topic. A silent tap
        // would read as a broken button.
        toast({
          title: "→ Published, nothing answered",
          description: `${topic} = ${payload} - add a Mock Response on this topic to give it an effect`,
        })
      }
    },
    [mockEngine, previewTopicValues, toast, previewSource, liveStatus, previewMqtt.clientRef, project.topics],
  )

  // What the preview shows for each topic while live: what the broker last
  // delivered, except where a finger is setting a level - that wins until the
  // broker says something new (decision 6). One map for the canvas and the
  // Topic Values panel alike, so the picture and the list cannot disagree
  // about what is set.
  // Just the requests, for the canvas to draw as markers. The values the
  // broker delivered go their own way, untouched - see askedValues above for
  // why these two must not be merged.
  // A released level whose end value was never answered, or a Switch's tap
  // nothing answered: the installation's last word is shown after all
  // (decision 6c) - just later.
  useEffect(() => {
    const waits = Object.values(askedValues)
      .map(askedValueDeadline)
      .filter((t): t is number => t !== undefined)
    if (waits.length === 0) return
    const timer = setTimeout(() => {
      const now = Date.now()
      setAskedValues((prev) => {
        const next = { ...prev }
        let changed = false
        for (const [t, a] of Object.entries(prev)) {
          const deadline = askedValueDeadline(a)
          if (deadline !== undefined && deadline <= now) {
            delete next[t]
            changed = true
          }
        }
        return changed ? next : prev
      })
    }, Math.max(0, Math.min(...waits) - Date.now()))
    return () => clearTimeout(timer)
  }, [askedValues])

  const shownAskedValues = useMemo(() => {
    const shown: Record<string, string> = {}
    for (const [topic, asked] of Object.entries(askedValues)) shown[topic] = asked.value
    return shown
  }, [askedValues])

  // A finger setting a level: hold what it is set to so the canvas follows the
  // hand, and publish it - while dragging at most every 250 ms, and always on
  // release (docs/2026-09-17-settable-level.md, decisions 2, 3 and 6). A
  // write format shapes what is published, never what is held
  // (tasks/ha-templates-stage2-plan.md, decision 3).
  const handlePreviewSetLevel = useCallback(
    (obj: ScreenObject, value: number, final: boolean) => {
      const topic = obj.properties.topic as string | undefined
      const setpointTopic = obj.properties.setpointTopic as string | undefined
      const writeTopic = obj.properties.writeTopic as string | undefined
      if (!writeTopic) return
      const payload = String(value)

      // The marker's topic: where an answer would arrive, and therefore what
      // the request is keyed by.
      const markerTopic = setpointTopic || topic
      const now = Date.now()
      // A local topic is set by the write itself; no answer is awaited.
      if (markerTopic && !isLocalTopic(project.topics, markerTopic)) {
        setAskedValues((prev) => {
          // Already answered while the hand rested: a bridge publishes only
          // changes, so no second answer comes - the request ends now.
          if (final && sameLevel(liveValues[markerTopic], payload)) {
            if (!prev[markerTopic]) return prev
            const next = { ...prev }
            delete next[markerTopic]
            return next
          }
          return {
            ...prev,
            [markerTopic]: {
              value: payload,
              seen: prev[markerTopic]?.seen ?? liveValues[markerTopic],
              holding: !final,
              awaitUntil: final ? now + LEVEL_AWAIT_MS : undefined,
            },
          }
        })
      }

      const last = lastLevelPublishRef.current.get(writeTopic) ?? 0
      if (!final && now - last < LEVEL_PUBLISH_MIN_MS) return
      lastLevelPublishRef.current.set(writeTopic, now)
      const sent = formatWrite(payload, obj.properties.writeFormat as WriteFormat | undefined)
      if (sent !== undefined) handlePreviewPublish(writeTopic, sent)
    },
    [handlePreviewPublish, liveValues, previewSource, project.topics],
  )

  // A Switch tap, held the way a level's marker is held: keyed by the topic an
  // answer would arrive on, dropped the moment one does (see askedValues).
  const handlePreviewAsk = useCallback(
    (topic: string, expected: string) => {
      if (!topic || isLocalTopic(project.topics, topic)) return
      setAskedValues((prev) => ({
        ...prev,
        [topic]: { value: expected, seen: prev[topic]?.seen ?? liveValues[topic], giveUpAt: Date.now() + SWITCH_AWAIT_MS },
      }))
    },
    [liveValues, project.topics],
  )

  // `swiped`: a swipe on the screen ran it, and the screen sliding over
  // says where it went - no toast for that.
  // Set below, once the preview's values are known (lib/button-values.ts).
  const previewScopeRef = useRef<PlaceholderScope | null>(null)
  const handlePreviewButtonAction = useCallback(
    (action: HardwareButtonAction, swiped?: boolean) => {
      // Any screen change closes an open popup, as it does on the device.
      if (
        action.type === "next-screen" ||
        action.type === "previous-screen" ||
        action.type === "goto-screen" ||
        action.type === "goto-neighbour"
      ) {
        setPreviewPopupId(null)
      }
      if (action.type === "next-screen" || action.type === "previous-screen") {
        // The main row: masters, popups, hidden and docked screens aren't in
        // it - see lib/screen-graph.ts.
        const target = pagedScreen(project.screens, previewScreenId ?? undefined, action.type === "next-screen" ? 1 : -1)
        if (!target) return
        setPreviewScreenId(target.id)
        if (!swiped) toast({ title: action.type === "next-screen" ? "→ Next screen" : "→ Previous screen", description: target.name })
      } else if (action.type === "goto-neighbour") {
        // The neighbour on that side, if one is docked there; else nothing,
        // as on a device (decision 16).
        const fromId = previewScreenId ?? currentScreenId
        const targetId = action.side ? neighboursOf(project.screens, fromId)[action.side] : undefined
        const target = project.screens.find((s) => s.id === targetId)
        if (!target) return
        setPreviewScreenId(target.id)
        if (!swiped) toast({ title: `→ ${describeNeighbourSide(action.side)}`, description: target.name })
      } else if (action.type === "goto-screen") {
        const target = project.screens.find((s) => s.id === action.targetScreenId)
        if (!target) {
          toast({ title: "Button action failed", description: "No screen configured for this button", variant: "destructive" })
          return
        }
        setPreviewScreenId(target.id)
        toast({ title: "→ Go to screen", description: target.name })
      } else if (action.type === "open-popup") {
        const target = project.screens.find((s) => s.id === action.targetScreenId && isPopup(s))
        if (!target) {
          toast({ title: "Button action failed", description: "No popup configured for this button", variant: "destructive" })
          return
        }
        setPreviewPopupId(target.id)
        toast({ title: "→ Open popup", description: target.name })
      } else if (action.type === "close-popup") {
        setPreviewPopupId(null)
      } else if (action.type === "send-mqtt") {
        // With values, only when, then clearing - as a device does it
        // (lib/button-values.ts), in the values the preview shows now.
        const scope = previewScopeRef.current
        if (!scope || !usesButtonValues(action)) {
          if (!action.mqttTopic) return
          handlePreviewPublish(action.mqttTopic, action.mqttMessage ?? "")
          return
        }
        const pressed = pressedMessage(action, scope)
        if (!pressed.send) {
          toast({ title: "Not sent", description: action.onlyWhen ? `${action.onlyWhen} is not yes` : "No topic" })
          return
        }
        handlePreviewPublish(pressed.send.topic, pressed.send.message)
        if (pressed.clear) handlePreviewPublish(pressed.clear, "")
      } else if (action.type === "adjust-level") {
        // What a detent does on the Knob (tasks/ring-adjust-plan.md): one step
        // from the value shown - the asked one while held, else the reported
        // one - written as a finger's release is, through handlePreviewSetLevel.
        const screen =
          project.screens.find((s) => s.id === (previewPopupId ?? previewScreenId)) ??
          project.screens.find((s) => s.id === currentScreenId)
        if (!screen) return
        const target = adjustTargetOf(action, screen, resolveMasterScreen(screen, project.screens))
        if (!target) return
        const reported = (topic: string | undefined) =>
          previewSource === "live"
            ? getLiveValueFromTopic(topic, liveValues)
            : getPreviewValueFromTopic(
                topic,
                project.topics.map((t) =>
                  t.topic in previewTopicValues ? { ...t, examples: [previewTopicValues[t.topic], ...t.examples.slice(1)] } : t,
                ),
              )
        const level = adjustedLevel(target, (switcher) => getActivePanel(switcher, reported))
        if (!level) return
        const markerTopic = (level.properties.setpointTopic as string | undefined) || (level.properties.topic as string | undefined)
        const asked = markerTopic ? askedValues[markerTopic] : undefined
        // A finger holding it wins.
        if (asked?.holding) return
        const value = adjustedValue(level, asked?.value ?? reported(markerTopic), action.direction ?? "up")
        if (value === null) return
        handlePreviewSetLevel(level, value, true)
      } else if (isRangeAction(action)) {
        // The time range of the screen shown (decision 15).
        const id = previewScreenId ?? currentScreenId
        const timeRange = project.screens.find((s) => s.id === id)?.timeRange
        const now = Date.now() / 1000
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
        setRangeViews((prev) => {
          const view = prev[id] ?? openView(timeRange)
          const next =
            action.type === "narrow-range"
              ? narrowed(view, now, tz)
              : action.type === "widen-range"
                ? widened(view, now, tz)
                : action.type === "move-range"
                  ? moved(view, action.rangeDirection ?? "earlier", now, tz)
                  : setRange(action.range ?? "24h")
          return { ...prev, [id]: next }
        })
      } else if (action.type === "open-device-settings") {
        // Nothing to open in a browser preview - the settings are drawn by
        // the device's firmware (docs/2026-11-18-device-settings.md). Just
        // confirms the button is wired correctly.
        toast({ title: "→ Would open the device settings", description: "Only happens on a real device" })
      } else if (action.type === "device-action") {
        // Same "confirm the wiring, don't fake the behavior" stance as the
        // device settings above, and here it's not even possible to fake: the designer
        // deliberately doesn't know what a device action does (see
        // lib/device-actions.ts) - only the firmware does.
        toast({
          title: `→ Would run "${describeDeviceAction(action.deviceActionId ?? "")}"`,
          description: "Only happens on a real device",
        })
      }
    },
    [project.screens, previewScreenId, previewPopupId, toast, handlePreviewPublish, project.topics, currentScreenId, previewSource, liveValues, previewTopicValues, askedValues, handlePreviewSetLevel],
  )

  // Direct edits from the Topic Values panel (typing a new value) go
  // through the same previewTopicValues override map a simulated
  // send-mqtt button action does - both are "a message just arrived on
  // this topic", just triggered from a different place.
  const handleSetPreviewTopicValue = useCallback(
    (topic: string, value: string) => {
      // Emptied, the device has none, as one that cannot measure it.
      if (value === "" && isDeviceTopic(project.topics, topic)) setLocalValues(({ [topic]: _gone, ...rest }) => rest)
      else if (isLocalTopic(project.topics, topic)) setLocalValues((prev) => ({ ...prev, [topic]: value }))
      else setPreviewTopicValues((prev) => ({ ...prev, [topic]: value }))
    },
    [project.topics],
  )

  // Switching screens invalidates any open tab-editing context - it refers
  // to an object on the screen being left.
  useEffect(() => {
    setEditingContainerId(null)
  }, [currentScreenId])

  // Log font metrics when project changes
  useEffect(() => {
    if (project.fonts && project.fonts.length > 0) {
      console.log(`[Font Metrics] Available fonts in project:`)
      project.fonts.forEach((font, index) => {
        console.log(`[Font Metrics] ${index + 1}. ${font.name} (ID: ${font.id}) - Size: ${font.size}px, baselineOffset: ${font.baselineOffset?.toFixed(2) || 'undefined'}px`)
      })
    }
  }, [project.fonts])

  // BDF font loading removed - now using TTF fonts only

  useEffect(() => {
  }, [currentScreenId])

  const currentScreen = project.screens.find((s) => s.id === currentScreenId)!

  // The screen actually shown on canvas while previewing - falls back to
  // currentScreen if previewScreenId hasn't been set yet (shouldn't happen
  // once isPreviewMode is true, since enterPreviewMode always sets it, but
  // keeps this safe to read unconditionally either way).
  const previewScreen = useMemo(() => {
    if (!isPreviewMode) return currentScreen
    return project.screens.find((s) => s.id === previewScreenId) ?? currentScreen
  }, [isPreviewMode, previewScreenId, project.screens, currentScreen])

  // The popup open over previewScreen, if any; the canvas then shows it, with
  // previewScreen underneath (popupUnderlay).
  const previewPopup = useMemo(
    () => (isPreviewMode && previewPopupId ? project.screens.find((s) => s.id === previewPopupId && isPopup(s)) : undefined),
    [isPreviewMode, previewPopupId, project.screens],
  )
  const popupUnderlay = useMemo(() => {
    if (!previewPopup) return undefined
    const master = resolveMasterScreen(previewScreen, project.screens)
    return { screen: previewScreen, masterObjects: master?.objects ?? [], masterScreen: master }
  }, [previewPopup, previewScreen, project.screens])

  // The screen actually shown on canvas (see `previewScreen` above) may
  // have a master assigned - resolve its objects here so Canvas can draw
  // them merged in without needing to know about the master mechanism or
  // the full screens array itself. Respects the per-screen "Show master"
  // toggle (default true) and resolves to nothing if the referenced master
  // was deleted (masterScreenId nulled out on delete, but defensive here
  // too).
  const displayedScreen = isPreviewMode ? (previewPopup ?? previewScreen) : currentScreen
  // Also what canvas.tsx resolves hardware-button-action inheritance
  // against (see lib/hardware-button-actions.ts) - the same showMaster gate
  // decides both, so one resolution serves both concerns.
  const displayedScreenMaster = useMemo(
    () => resolveMasterScreen(displayedScreen, project.screens),
    [displayedScreen.masterScreenId, displayedScreen.showMaster, project.screens],
  )
  const masterObjects = useMemo(() => displayedScreenMaster?.objects ?? [], [displayedScreenMaster])

  // The preview's neighbours, drawn out of sight for a swipe to slide against.
  const swipeNeighboursRef = useRef<HTMLDivElement>(null)
  const swipeNeighbourCanvas = useCallback(
    (side: ScreenEdge) => swipeNeighboursRef.current?.querySelector<HTMLCanvasElement>(`[data-swipe-neighbour="${side}"] canvas`) ?? null,
    [],
  )

  // The variant the canvas and the thumbnails show: in the preview, light or
  // dark as the installation says (THEME_STATE_TOPIC), as a colour device
  // shows it; without a word from it, and outside the preview, the Dark
  // switch's - which stays a view and does not follow the topic
  // (docs/2026-09-25-theme-topic.md).
  const variantOfTopic =
    isPreviewMode &&
    variantFromTopic(previewSource === "live" ? liveValues[THEME_STATE_TOPIC] : previewTopicValues[THEME_STATE_TOPIC])
  const themeFromTopic = !!variantOfTopic
  const shownVariant: Variant = variantOfTopic || themeVariant

  // Live, the light/dark switch shows the variant the view is in where the
  // broker has said nothing of it.
  // And the local topics' values, which are the preview's own.
  const liveValuesWithTheme = useMemo(
    () => ({ ...(liveValues[THEME_STATE_TOPIC] ? liveValues : { ...liveValues, [THEME_STATE_TOPIC]: shownVariant }), ...localValues }),
    [liveValues, shownVariant, localValues],
  )

  // What the view reads, for the live preview to redraw at once (#58); and
  // when the view changes, everything the broker has given so far.
  useEffect(() => {
    if (!isPreviewMode) return
    heardTopicsRef.current = previewHeardTopics(
      [displayedScreen, displayedScreenMaster, popupUnderlay?.screen, popupUnderlay?.masterScreen],
      project.screens,
      project.combinedTopics,
    )
    if (Object.keys(liveAllRef.current).length > 0) setLiveValues({ ...liveAllRef.current })
  }, [isPreviewMode, displayedScreen, displayedScreenMaster, popupUnderlay, project.screens, project.combinedTopics])

  // project.topics with previewTopicValues applied as each topic's current
  // "example" - every existing consumer (TopicSelector, getPreviewValueFromTopic,
  // canvas rendering) already just reads topic.examples[0], so overriding it
  // here is enough to make an edited value show up everywhere without any of
  // them needing to know preview mode exists.
  const previewTopics = useMemo(() => {
    // The navigator's light/dark switch reads schaltli/state/theme, which a
    // project need not have among its topics (lib/navigator-entries.ts).
    const topics = withThemeSwitchAssets(project).topics as Topic[]
    if (!isPreviewMode) return topics
    // A local topic, or the device's own, shows the preview's value, and none
    // before it has one - its examples are not a value it would have on a display.
    return topics.map((topic) =>
      topic.local || topic.device
        ? { ...topic, examples: topic.topic in localValues ? [localValues[topic.topic], ...topic.examples] : [] }
        : topic.topic in previewTopicValues
          ? { ...topic, examples: [previewTopicValues[topic.topic], ...topic.examples.slice(1)] }
          : topic,
    )
  }, [isPreviewMode, previewTopicValues, localValues, project])

  // The values the preview shows, for a button's message to be built from at
  // its press (lib/button-values.ts) - kept in a ref, since the handler that
  // reads it is made before these values are.
  previewScopeRef.current = placeholderScope({
    topics: previewTopics,
    liveValues: isPreviewMode && previewSource === "live" ? liveValuesWithTheme : null,
    separators: projectSeparators(project.settings),
    combinedTopics: project.combinedTopics,
  })

  const selectedObject = useMemo(() => {
    if (!selectedObjectIds.length) return null
    return findObjectById(currentScreen.objects, selectedObjectIds[0])
  }, [selectedObjectIds, currentScreen.objects])

  // The switcher panel open for editing, in the shape the switcher's own
  // property panel reads: the open container itself, or the panel it sits
  // in when it is a group inside one.
  const editingTabContext = useMemo(() => {
    let node = editingContainerId ? findObjectById(currentScreen.objects, editingContainerId) : null
    while (node) {
      const parent: ScreenObject | null = findParentOf(currentScreen.objects, node.id)?.parent ?? null
      if (node.type === "panel" && parent) return { tabControlId: parent.id, panelId: node.id }
      node = parent
    }
    return null
  }, [editingContainerId, currentScreen.objects])

  const selectedObjects = useMemo(() => {
    return selectedObjectIds
      .map((id) => findObjectById(currentScreen.objects, id))
      .filter((obj): obj is ScreenObject => obj !== null)
  }, [selectedObjectIds, currentScreen.objects])

  // Leaves the container being edited unless the newly-selected id is in
  // it - or is the open panel itself (clicking its tab in the strip selects
  // the panel to show its condition in the property panel, and must not
  // immediately re-close what it just opened). Selecting the tab-control
  // itself deliberately DOES exit editing - see canvas.tsx's handleMouseDown,
  // where clicking empty space inside the container (but not on any child)
  // selects the tab-control precisely so you can move/resize the container
  // instead of continuing to work on the panel's contents. The same for a
  // group: selecting it is being outside it. With containers nested, only as
  // far out as needed - selecting a panel's object while inside a group in
  // that panel lands in the panel (editingContainerAfterSelecting).
  const clearEditingUnlessRelated = useCallback(
    (id: string | null) => {
      setEditingContainerId((prev) => editingContainerAfterSelecting(currentScreen.objects, prev, id))
    },
    [currentScreen.objects],
  )

  const onSelectObject = useCallback((id: string | null, modifierKey = false) => {
    clearEditingUnlessRelated(id)

    if (id === null) {
      setSelectedObjectIds([])
      setFocusedHardwareButton(null)
      return
    }

    setFocusedHardwareButton(null)

    if (modifierKey) {
      setSelectedObjectIds((prev) => {
        if (prev.includes(id)) {
          // Remove from selection if already selected
          return prev.filter((objId) => objId !== id)
        } else {
          // Add to selection
          return [...prev, id]
        }
      })
    } else {
      // Single selection (replace current selection)
      setSelectedObjectIds([id])
    }
  }, [clearEditingUnlessRelated])

  const onSelectObjects = useCallback((ids: string[]) => {
    setSelectedObjectIds(ids)
  }, [])

  // A text or level label that names a topic the project does not declare
  // gets it declared - as a block does with its own - so the device, which
  // subscribes to the declared topics, hears it (docs/2026-09-25-text-
  // placeholders.md). Type text and no examples: nothing is known about it
  // yet, and a made-up example would be shown as if it were.
  const declareTopics = useCallback((names: string[]) => {
    // `van/data#temp` names the topic `van/data`; the rest is a path into it.
    const bare = names.map((name) => name.split("#")[0])
    setProject((prev) => {
      // One the device could supply is not declared as a topic of the
      // broker's: it is switched on in Settings › Topics.
      const missing = bare.filter((name, i) => name && bare.indexOf(name) === i && !prev.topics.some((t) => t.topic === name) && !suppliedBy(prev.settings.deviceTopics, name))
      if (missing.length === 0) return prev
      return {
        ...prev,
        topics: [...prev.topics, ...missing.map((topic, index) => ({ id: `topic_${Date.now() + index}`, topic, type: "text" as const, examples: [] }))],
      }
    })
  }, [])

  const updateObject = useCallback(
    (objectId: string, updates: Partial<ScreenObject>) => {
      setProject((prev) => ({
        ...prev,
        screens: prev.screens.map((screen) =>
          screen.id === currentScreenId
            ? { ...screen, objects: honest(updateObjectById(screen.objects, objectId, sizedAsTable(screen.objects, objectId, updates, layoutScaleOf(prev))), prev.settings.pixelsPerMm) }
            : screen,
        ),
      }))
    },
    [currentScreenId],
  )

  // «Convert to» (lib/convert-object.ts): the object replaced by its family's
  // other type, the same id, in one change - one undo step.
  const convertObjectTo = useCallback(
    (objectId: string, type: ConvertibleType) => {
      setProject((prev) => {
        const screen = prev.screens.find((s) => s.id === currentScreenId)
        const objects = screen && convertInTree(screen.objects, objectId, type, layoutScaleOf(prev))
        if (!objects) return prev
        return {
          ...prev,
          screens: prev.screens.map((s) => (s.id === currentScreenId ? { ...s, objects: honest(objects, prev.settings.pixelsPerMm) } : s)),
        }
      })
    },
    [currentScreenId],
  )

  const updateObjects = useCallback(
    (objectIds: string[], updates: Partial<ScreenObject>) => {
      setProject((prev) => ({
        ...prev,
        screens: prev.screens.map((screen) =>
          screen.id === currentScreenId
            ? { ...screen, objects: honest(updateObjectsById(screen.objects, objectIds, updates), prev.settings.pixelsPerMm) }
            : screen,
        ),
      }))
    },
    [currentScreenId],
  )

  // Backs the object tree's "Screen" root (clicking it just clears object
  // selection - see onSelectObject(null) below - landing on the now-
  // enriched ScreenProperties fallback panel, which renders
  // ScreenEditorFields the same way project-settings-dialog.tsx's Screens
  // tab does, 2026-08-16). currentScreenId-scoped, not screenId-parameterized
  // like project-settings-dialog.tsx's equivalents - this panel only ever
  // edits the screen currently being viewed.
  const renameCurrentScreen = useCallback(
    (name: string) => {
      setProject((prev) => ({
        ...prev,
        screens: prev.screens.map((screen) => (screen.id === currentScreenId ? { ...screen, name } : screen)),
      }))
    },
    [currentScreenId],
  )

  // A screen's theme; undefined inherits (its master's, else the project's).
  // One undo step, like every other edit here.
  const setCurrentScreenTheme = useCallback(
    (themeId: string | undefined) => {
      setProject((prev) => ({
        ...prev,
        screens: prev.screens.map((screen) => (screen.id === currentScreenId ? { ...screen, themeId } : screen)),
      }))
    },
    [currentScreenId],
  )

  // Another master can bring another typography: the screen's styled text
  // is resolved again.
  const setCurrentScreenMaster = useCallback(
    (masterScreenId: string | undefined) => {
      setProject((prev) =>
        resolveScale({
          ...prev,
          screens: prev.screens.map((screen) => (screen.id === currentScreenId ? { ...screen, masterScreenId } : screen)),
        }),
      )
    },
    [currentScreenId],
  )

  // A screen's typography; undefined inherits its master's. Its styled text,
  // and on a master that of every screen inheriting it, takes the new fonts.

  const setCurrentScreenTypography = useCallback(
    (typography: string | undefined) => {
      setProject((prev) =>
        resolveScale({
          ...prev,
          screens: prev.screens.map((screen) => (screen.id === currentScreenId ? { ...screen, typography } : screen)),
        }),
      )
    },
    [currentScreenId],
  )

  const setCurrentScreenType = useCallback(
    (type: ScreenType) => {
      setProject((prev) => ({
        ...prev,
        screens: prev.screens.map((screen) => (screen.id === currentScreenId ? withScreenType(screen, type) : screen)),
      }))
    },
    [currentScreenId],
  )

  const setCurrentScreenShowMaster = useCallback(
    (showMaster: boolean) => {
      setProject((prev) => ({
        ...prev,
        screens: prev.screens.map((screen) => (screen.id === currentScreenId ? { ...screen, showMaster } : screen)),
      }))
    },
    [currentScreenId],
  )

  // Any of the current screen's own fields («Hide screen», …).
  const patchCurrentScreen = useCallback(
    (patch: Partial<ProjectScreen>) => {
      setProject((prev) => ({
        ...prev,
        screens: prev.screens.map((screen) => (screen.id === currentScreenId ? { ...screen, ...patch } : screen)),
      }))
    },
    [currentScreenId],
  )

  // A history below the page (tasks/charts-designer-plan.md decision 10): made
  // from its controls, docked below it, and opened.
  const addHistoryBelow = useCallback(() => {
    const made = withHistoryBelow(project, currentScreenId)
    if (!made) return
    setProject(made.project)
    setCurrentScreenId(made.newId)
  }, [project, currentScreenId])

  const clearCurrentScreenIcon = useCallback(() => {
    setProject((prev) => ({
      ...prev,
      screens: prev.screens.map((screen) =>
        screen.id === currentScreenId ? { ...screen, iconAssetId: undefined } : screen,
      ),
    }))
  }, [currentScreenId])

  // parentId: when set, the new object is appended to that object's
  // .children (e.g. the panel currently open for editing in a tab-control)
  // instead of the screen's own top-level objects. zIndex is still scoped
  // to siblings at whichever level the object actually lands in - a
  // top-level object's zIndex is only ever compared against other
  // top-level objects, a panel-child's only against its own siblings (see
  // lib/object-order.ts's sortChildrenByZIndex on the render side).
  const addObject = useCallback(
    // `at`: the cell or row line of a table the click was over
    // (lib/table.ts tableDropAt) - which table, or the screen's own (null),
    // and where in it.
    (
      object: Omit<ScreenObject, "id" | "zIndex">,
      parentId?: string,
      at?: { snap: SnapDrop },
    ) => {
      trackDemo("insert", object.type)
      // Drawn where a table put together by snapping takes it: added, then
      // snapped there as if dragged (docs/2026-10-09-snap-tables.md).
      if (at && "snap" in at) {
        // What it holds gets ids too: a block placed as a card
        // (docs/2026-11-03-card-blocks.md) brings its heading and parts.
        const fresh = withFreshIds({ ...object, id: "", zIndex: 0 } as ScreenObject, project.nextId)
        const id = fresh.object.id
        const newTableId = `obj-${fresh.nextId}`
        const drop = at.snap
        setProject((prev) => {
          const scale = layoutScaleOf(prev)
          const add = (list: ScreenObject[]) =>
            applySnapDrop([...list, { ...fresh.object, zIndex: Math.max(0, ...list.map((o) => o.zIndex)) + 1 }], id, drop, scale, newTableId)
          return {
            ...prev,
            nextId: fresh.nextId + (drop.kind === "pair" ? 1 : 0),
            screens: prev.screens.map((screen) => {
              if (screen.id !== currentScreenId) return screen
              if (!parentId) return { ...screen, objects: add(screen.objects) }
              const space = findObjectById(screen.objects, parentId)
              return space ? { ...screen, objects: updateObjectById(screen.objects, parentId, { children: add(space.children ?? []) }) } : screen
            }),
          }
        })
        setEditingContainerId(drop.kind === "table" ? drop.tableId : newTableId)
        setSelectedObjectIds([id])
        setJustCreatedId(id)
        return
      }
      const siblings = parentId ? (findObjectById(currentScreen.objects, parentId)?.children ?? []) : currentScreen.objects

      const newObject: ScreenObject = {
        ...object,
        id: `obj-${project.nextId}`,
        zIndex: Math.max(...siblings.map((o) => o.zIndex), 0) + 1,
      }

      setProject((prev) => ({
        ...prev,
        nextId: prev.nextId + 1,
        screens: prev.screens.map((screen) =>
          screen.id === currentScreenId
            ? {
                ...screen,
                objects: parentId
                  ? insertObjectIntoParent(screen.objects, parentId, newObject)
                  : insertObjectInOrder(screen.objects, newObject),
              }
            : screen,
        ),
      }))

      setSelectedObjectIds([newObject.id])
      setJustCreatedId(newObject.id)
    },
    [currentScreen.objects, currentScreenId, project.nextId],
  )

  // Several objects at once, which addObject cannot do: it reads nextId from
  // the render it was created in, so two calls in one tick both take the same
  // number and the second object arrives with the first one's id. A building
  // block is the first thing to place more than one object at a time, and it
  // did exactly that (2026-09-16: a label and a level indicator, both obj-29,
  // and the editor then treated them as one).
  const addObjects = useCallback(
    (objects: Omit<ScreenObject, "id" | "zIndex">[], parentId?: string) => {
      if (objects.length === 0) return
      trackDemo("insert", objects.map((o) => o.type).join(","))
      const created: string[] = []
      // flushSync: the ids are known once the updater has run, and React 19
      // runs it at the next render, not at the call as React 18 did (#61).
      flushSync(() => setProject((prev) => {
        // Reset rather than append: React may run an updater twice, and the
        // ids of the discarded run must not end up in the selection.
        created.length = 0
        const screen = prev.screens.find((s) => s.id === currentScreenId)
        if (!screen) return prev
        const siblings = parentId ? (findObjectById(screen.objects, parentId)?.children ?? []) : screen.objects
        let zIndex = Math.max(...siblings.map((o) => o.zIndex), 0)
        let nextId = prev.nextId
        let objects_ = screen.objects
        for (const object of objects) {
          // Every descendant gets an id too: a block arrives as a group
          // (lib/bausteine.ts blockTable) with its pieces inside.
          const fresh = withFreshIds({ ...object, id: "", zIndex: ++zIndex } as ScreenObject, nextId)
          const newObject = fresh.object
          nextId = fresh.nextId
          created.push(newObject.id)
          objects_ = parentId
            ? insertObjectIntoParent(objects_, parentId, newObject)
            : insertObjectInOrder(objects_, newObject)
        }
        return {
          ...prev,
          nextId,
          screens: prev.screens.map((s) => (s.id === currentScreenId ? { ...s, objects: objects_ } : s)),
        }
      }))
      setSelectedObjectIds(created)
    },
    [currentScreenId],
  )

  // A tile pressed on the Prebuilt tab (docs/2026-11-05-quick-blocks.md,
  // decisions 3 and 7): no options asked - the Block tool armed with the
  // entry's defaults and what the listener has heard on its topics, carried
  // onto the screen with the button held or hanging at the pointer after a
  // click, like a tool's object. The same tile again while it is in hand
  // gives it up. Its icons were fetched when the tab showed it; still on
  // their way, it waits for them a moment, as Insert did.
  const pressGenerationRef = useRef(0)
  const pressPrebuilt = useCallback(
    (entry: CatalogEntry) => {
      const press = ++pressGenerationRef.current
      // In hand already: pressed again it is carried as it is - given up only
      // by a click on its row (giveUpPrebuilt), so it can be dragged onto the
      // screen after it was clicked (the user, 2026-11-06).
      if (activeTool === "baustein" && armedBlock?.entry.id === entry.id) {
        setRibbonPress(true)
        return
      }
      // The display's own: nothing to fetch and no controls to choose
      // a look for (lib/device-battery.ts).
      if (entry.id === BATTERY_ENTRY.id) {
        setArmedBlock({ entry, values: {}, options: { label: entry.label, look: "", icon: null } })
        setActiveTool("baustein")
        setRibbonPress(true)
        return
      }
      const values: Record<string, string> = {}
      for (const topic of readTopicsOf([entry])) {
        const heard = brokerStore.get(topic)?.messages[0]
        if (heard) values[topic] = heard.payload
      }
      const types = project.settings.supportedObjectTypes
      const arm = (icons: { icon: BausteinOptions["icon"]; stateIcons?: Record<string, NonNullable<BausteinOptions["icon"]>> }) => {
        if (press !== pressGenerationRef.current) return
        setArmedBlock({ entry, values, options: defaultOptions(entry, types, icons) })
        setActiveTool("baustein")
        setRibbonPress(true)
      }
      const now = entryIconsNow(entry)
      if (now) return arm(now)
      const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), PREBUILT_ICON_WAIT_MS))
      Promise.race([entryIcons(entry), late]).then((icons) => arm(icons ?? { icon: null }))
    },
    [activeTool, armedBlock, project.settings.supportedObjectTypes],
  )

  // The row of the prebuilt in hand clicked again: given up.
  const giveUpPrebuilt = useCallback(() => {
    pressGenerationRef.current++
    setArmedBlock(null)
    setActiveTool("select")
  }, [])

  // The rectangle is dragged: build the block's objects, and register the
  // topics they bind to where the project does not have them yet - an object
  // bound to a topic the project never declares is one the device never
  // subscribes to - with what the broker holds as the first example.
  // An armed block built for `rect`: its objects as placed - styled, at M
  // where the device gives a scale - and `register`, which adds the topics
  // and icons it brings to the project.
  const buildArmed = useCallback(
    (
      armed: NonNullable<typeof armedBlock>,
      rect: { x: number; y: number; width: number; height: number },
    ): { built: BausteinBuildResult; stepped: Omit<ScreenObject, "id" | "zIndex">[]; register: () => void } => {
      const { entry, values, options } = armed

      // The XL size's font (the old Label style), on a device with a scale.
      const scale = screenTextScale(project, currentScreen)
      const label = scale ? fontFor("xl", false, scale.typography, project.fonts, scale.pixelsPerMm) : undefined
      const labelFont = label
        ? { id: label.id, size: label.size, internalName: label.internalName, name: label.name, format: label.format }
        : undefined

      // An icon the project already has - picked for a screen, say - is used
      // as it is rather than brought a second time under another id.
      const existingIcon = options.icon
        ? project.assets.find((asset) => asset.type === "icon" && asset.name === options.icon!.name)
        : undefined
      // The scaled topics it brings, under a free name where theirs is taken.
      const { built, add: addCombined } = adoptCombinedTopics(buildEntry({
        entry,
        options: existingIcon && options.icon ? { ...options, icon: { ...options.icon, assetId: existingIcon.id } } : options,
        rect,
        palette: ROLE_PALETTE,
        // Label on a device with a scale (docs/2026-09-30-size-scale.md);
        // elsewhere sized against the panel - see blockFont().
        font: labelFont ?? blockFont(project.fonts, project.screenWidth, project.screenHeight),
        reported: values,
        // A value's last hours beside it, where the device draws charts
        // (docs/2026-11-11-value-cards.md, decision 7).
        charts: project.settings.supportedObjectTypes?.includes("chart") === true,
      }), project.combinedTopics)

      const register = () => setProject((prev) => {
        const missing = built.topics.filter((topic) => !prev.topics.some((t) => t.topic === topic.topic))
        // Icons the block draws, once each, however often it is placed.
        const missingAssets = (built.assets ?? []).filter((asset) => !prev.assets.some((a) => a.id === asset.id))
        const missingCombined = addCombined.filter((ct) => !(prev.combinedTopics ?? []).some((c) => c.name === ct.name))
        if (missing.length === 0 && missingAssets.length === 0 && missingCombined.length === 0) return prev
        return {
          ...prev,
          // Same id shape the Topics settings and MQTT discovery produce
          // (`topic_<ms>`); nextId belongs to objects.
          topics: [...prev.topics, ...missing.map((topic, index) => ({ ...topic, id: `topic_${Date.now() + index}` }))],
          assets: [...prev.assets, ...missingAssets],
          ...(missingCombined.length > 0
            ? { combinedTopics: [...(prev.combinedTopics ?? []), ...missingCombined.map((ct, index) => ({ ...ct, id: `ct_${Date.now() + index}` }))] }
            : {}),
        }
      })
      // Every text the block writes in the Label font is in the Label style,
      // so it shows as Label, not Custom, and follows a device change.
      // A part the description sets small is in the Caption style instead.
      const styled = (object: Omit<ScreenObject, "id" | "zIndex">): Omit<ScreenObject, "id" | "zIndex"> => {
        const { blockTextStyle, ...properties } = object.properties ?? {}
        // In a font of its own, as tall as that font's line (lib/size-scale.ts inFont).
        const restyled = (font: ReturnType<typeof styledFont>) => (font ? inFont({ ...object, properties }, font, project.fonts) : { ...object, properties })
        if (blockTextStyle === "caption") {
          return restyled(scale ? styledFont("standard", false, scale, project.fonts) : undefined)
        }
        // A value card's name and number in their own sizes (docs/2026-11-11-value-cards.md).
        if (typeof blockTextStyle === "string" && (TEXT_STYLES as readonly string[]).includes(blockTextStyle)) {
          return restyled(scale ? styledFont(blockTextStyle as TextStyle, false, scale, project.fonts) : undefined)
        }
        return labelFont && properties.fontId === labelFont.id ? { ...object, properties: { ...properties, textStyle: "xl", textBold: false } } : object
      }
      const pieces = built.objects.map(styled)
      // Its controls at M where the device gives a scale, wherever it lands -
      // on a free area too: there it once kept the rectangle's size, and the
      // same block appended through a table's «+» came out larger
      // (reported 2026-10-03).
      // A part the description sizes otherwise - «Nullen» in XS - takes its own.
      // And one inside a tile or a switcher's panel that the description
      // sizes - a choice in XS - too, in the Label style as the block's
      // own controls are.
      type Piece = Omit<ScreenObject, "id" | "zIndex">
      const within = (piece: Piece): Piece => {
        if (!piece.children) return piece
        const children = piece.children.map((child) => {
          // A text set in a size of its own - a value card's name and number
          // in a tile (lib/bausteine.ts valueTile) - in that size.
          const given = within(child as Piece)
          const inner = given.properties?.blockTextStyle !== undefined ? styled(given) : given
          if (!scale || inner.properties?.blockSizeStep === undefined || !stepKindOf(inner.type)) return inner
          const { blockSizeStep, ...properties } = styled(inner).properties ?? {}
          const own = { ...inner, properties }
          return { ...own, ...stepUpdates(own as ScreenObject, blockSizeStep, scale.pixelsPerMm, project.fonts) }
        })
        return { ...piece, children: children as ScreenObject[] }
      }
      const stepped = scale
        ? pieces.map((piece) => {
            const { blockSizeStep, ...properties } = piece.properties ?? {}
            const own = within({ ...piece, properties })
            return stepKindOf(piece.type) ? { ...own, ...stepUpdates(own as ScreenObject, blockSizeStep ?? "m", scale.pixelsPerMm, project.fonts) } : own
          })
        : pieces
      return { built, stepped, register }
    },
    [project, currentScreen, setProject],
  )

  // The block the Block tool holds, made when the screen is pressed and
  // carried: a card, of one part or several. Built at the width its parts
  // have in a card half the screen wide - what a bar or slider takes as its
  // length.
  const blockRegisterRef = useRef<(() => void) | null>(null)
  const armedBlockCarry = useCallback(():
    | { table: Omit<ScreenObject, "id" | "zIndex"> }
    | null => {
    blockRegisterRef.current = null
    if (!armedBlock) return null
    // Two plain icons side by side, no card: small enough for a header.
    if (armedBlock.entry.id === BATTERY_ENTRY.id) {
      const at = screenTextScale(project, currentScreen)
      const { table, assets } = batteryPrebuilt({
        topics: project.topics,
        assets: project.assets,
        palette: ROLE_PALETTE,
        sized: (icon) => (at ? { ...icon, ...stepUpdates(icon as ScreenObject, "s", at.pixelsPerMm, project.fonts) } : icon),
      })
      blockRegisterRef.current = () =>
        setProject((prev) => {
          const missing = assets.filter((asset) => !prev.assets.some((a) => a.id === asset.id))
          return missing.length === 0 ? prev : { ...prev, assets: [...prev.assets, ...missing] }
        })
      return { table }
    }
    const width = blockPartsRoom(project.screenWidth, layoutScaleOf(project))
    const { built, stepped, register } = buildArmed(armedBlock, { x: 0, y: 0, width, height: 40 })
    blockRegisterRef.current = register
    // A card, of one part too (the user, 2026-11-06), its name at the top
    // (docs/2026-11-03-card-blocks.md): half the screen wide, wider where its
    // parts need it, up to the screen less a margin each side.
    const textScale = screenTextScale(project, currentScreen)
    const smaller = textScale ? (style: "large" | "standard") => styledFont(style, false, textScale, project.fonts) : undefined
    return { table: fittedBlockCard({ ...built, objects: stepped }, layoutScaleOf(project), project.screenWidth, smaller) }
  }, [armedBlock, buildArmed, project, currentScreen])

  // A block of several parts let go: a table of its own at `at`, in the
  // space `parentId` names; the topics and icons it brings registered, the
  // Block tool put down.
  const placeBlockTable = useCallback(
    (table: Omit<ScreenObject, "id" | "zIndex">, at: { x: number; y: number }, parentId?: string, snap?: SnapDrop) => {
      const register = blockRegisterRef.current
      blockRegisterRef.current = null
      register?.()
      setArmedBlock(null)
      // A card let go where it snaps: into that table, or a table with its
      // neighbour, as a card from the Card tool (docs/2026-11-03-card-blocks.md).
      if (snap) addObject({ ...table, x: at.x, y: at.y }, parentId, { snap })
      else addObjects([{ ...table, x: at.x, y: at.y }], parentId)
    },
    [addObjects, addObject],
  )

  // Adds a new panel to a tab-control and immediately opens it for editing
  // (sets editingContainerId + selects the new panel) - a plain addObject()
  // call can't do the "select what you just created" part here, since it
  // only returns void and the new id (obj-${nextId}) needs to be known
  // synchronously to set editingContainerId in the same interaction, not
  // just inserted into the project tree.
  const addPanelToTabControl = useCallback(
    (tabControlId: string) => {
      const tabControl = findObjectById(currentScreen.objects, tabControlId)
      if (!tabControl) return
      const panelCount = tabControl.children?.length ?? 0
      const newPanel: ScreenObject = {
        id: `obj-${project.nextId}`,
        type: "panel",
        x: 0,
        y: 0,
        width: tabControl.width,
        height: tabControl.height,
        zIndex: panelCount + 1,
        properties: { comparisonOperator: "==", comparisonValue: "" },
      }

      setProject((prev) => ({
        ...prev,
        nextId: prev.nextId + 1,
        screens: prev.screens.map((screen) =>
          screen.id === currentScreenId
            ? { ...screen, objects: insertObjectIntoParent(screen.objects, tabControlId, newPanel) }
            : screen,
        ),
      }))

      setEditingContainerId(newPanel.id)
      setSelectedObjectIds([newPanel.id])
    },
    [currentScreen.objects, currentScreenId, project.nextId],
  )

  const deleteObject = useCallback(
    (objectId: string) => {
      setProject((prev) => ({
        ...prev,
        screens: prev.screens.map((screen) =>
          screen.id === currentScreenId ? { ...screen, objects: deleteObjects(screen.objects, [objectId], layoutScaleOf(prev)) } : screen,
        ),
      }))

      setSelectedObjectIds((prev) => prev.filter((id) => id !== objectId))
    },
    [currentScreenId],
  )

  // A dragged object let go near a table put together by snapping or a free
  // object (docs/2026-10-09-snap-tables.md): into the table, or a new table
  // with it. In the space being worked in - the screen, or the panel, group
  // or free area open - and then that table is open with the object chosen.
  const snapDrop = useCallback(
    (movingId: string, drop: SnapDrop) => {
      const newTableId = `obj-${project.nextId}`
      const tableId = drop.kind === "table" ? drop.tableId : newTableId
      setProject((prev) => {
        const scale = layoutScaleOf(prev)
        return {
          ...prev,
          nextId: drop.kind === "pair" ? prev.nextId + 1 : prev.nextId,
          screens: prev.screens.map((screen) => {
            if (screen.id !== currentScreenId) return screen
            if (!editingContainerId) return { ...screen, objects: applySnapDrop(screen.objects, movingId, drop, scale, newTableId) }
            const space = findObjectById(screen.objects, editingContainerId)
            if (!space) return screen
            return { ...screen, objects: updateObjectById(screen.objects, space.id, { children: applySnapDrop(space.children ?? [], movingId, drop, scale, newTableId) }) }
          }),
        }
      })
      setEditingContainerId(tableId)
      setSelectedObjectIds([movingId])
    },
    [currentScreenId, editingContainerId, project.nextId, setProject],
  )

  // Objects dragged into a free area or out of one (docs/2026-11-03-drop-
  // into-free.md): moved into `into` - the screen for null - where they stood
  // on the glass; a single one into a table in that area where `drop` says.
  // That area (or the table) is open afterwards, the objects still chosen.
  const moveIntoAreaOf = useCallback(
    (ids: string[], into: string | null, drop: SnapDrop | null) => {
      const newTableId = `obj-${project.nextId}`
      const snaps = !!drop && ids.length === 1
      // Onto an occupied cell: the cell's area, made around what stands in
      // it (lib/cell-area.ts), is where they end and what is open afterwards.
      const given = into
      into = areaMovedInto(currentScreen.objects, given)
      setProject((prev) => {
        const scale = layoutScaleOf(prev)
        return {
          ...prev,
          nextId: snaps && drop!.kind === "pair" ? prev.nextId + 1 : prev.nextId,
          screens: prev.screens.map((screen) => {
            if (screen.id !== currentScreenId) return screen
            let objects = moveIntoArea(screen.objects, ids, given, scale)
            if (objects === screen.objects) return screen
            if (snaps) {
              // Into a table there, in the space it went into.
              if (!into) objects = applySnapDrop(objects, ids[0], drop!, scale, newTableId)
              else {
                const space = findObjectById(objects, into)
                if (space) objects = updateObjectById(objects, space.id, { children: applySnapDrop(space.children ?? [], ids[0], drop!, scale, newTableId) })
              }
            }
            return { ...screen, objects }
          }),
        }
      })
      setEditingContainerId(snaps ? (drop!.kind === "table" ? drop!.tableId : newTableId) : into)
      setSelectedObjectIds(ids)
    },
    [currentScreen.objects, currentScreenId, project.nextId, setProject],
  )

  // A table's cell made an area around the object alone in it
  // (docs/2026-11-16-areas.md, decisions 12 and 13; lib/cell-area.ts): docked
  // to an edge of the cell, or the cell given a look. The cell is open
  // afterwards, the object still chosen.
  const makeCellArea = useCallback(
    (id: string, own: { dock?: string; look?: string }) => {
      setProject((prev) => {
        const scale = layoutScaleOf(prev)
        return {
          ...prev,
          screens: prev.screens.map((screen) => {
            if (screen.id !== currentScreenId) return screen
            const made = withCellArea(screen.objects, id, scale, own.look ? { look: own.look } : {})
            if (!made.areaId) return screen
            const inner = own.dock ? findObjectById(made.objects, id) : null
            if (!inner) return { ...screen, objects: made.objects }
            const { anchor: _anchor, ...rest } = inner.properties ?? {}
            return { ...screen, objects: updateObjectById(made.objects, id, { properties: { ...rest, dock: own.dock } }) }
          }),
        }
      })
      setEditingContainerId(cellAreaId(id))
      setSelectedObjectIds([id])
    },
    [currentScreenId, setProject],
  )

  // Objects carried from the object tree (docs/2026-11-07-tree-carry-and-
  // merge.md): from wherever they are to `target` - onto the canvas, into a
  // card, a cell or a new row of a table, or merged with one. One undo step.
  // What they went into is open afterwards, the objects still chosen.
  const carryTo = useCallback(
    (ids: string[], target: CarryTarget) => {
      const newTableId = `obj-${project.nextId}`
      const snap = ids.length === 1 ? (target.snap ?? null) : null
      setProject((prev) => {
        const scale = layoutScaleOf(prev)
        return {
          ...prev,
          nextId: snap?.kind === "pair" ? prev.nextId + 1 : prev.nextId,
          screens: prev.screens.map((screen) =>
            screen.id !== currentScreenId ? screen : { ...screen, objects: carryObjects(screen.objects, ids, { ...target, snap }, scale, newTableId) },
          ),
        }
      })
      setEditingContainerId(snap ? (snap.kind === "table" ? snap.tableId : newTableId) : areaMovedInto(currentScreen.objects, target.into))
      // A merged table is gone; its objects stand in the other one.
      setSelectedObjectIds(snap?.kind === "table" && snap.merge ? [] : ids)
    },
    [currentScreenId, project.nextId, setProject],
  )

  // An object dragged out of a table put together by snapping and let go
  // (docs/2026-10-09-snap-tables.md, Task 6): out of the table, its top left
  // corner at `to` in the space the table stands in, then snapped where
  // `drop` says or left free. That space is open afterwards, or the table
  // it snapped into; the object stays chosen.
  const snapMoveOut = useCallback(
    (tableId: string, objectId: string, to: { x: number; y: number }, drop: SnapDrop | null) => {
      const newTableId = `obj-${project.nextId}`
      const parentId = findParentOf(currentScreen.objects, tableId)?.parent?.id ?? null
      setProject((prev) => {
        const scale = layoutScaleOf(prev)
        const move = (list: ScreenObject[]) => moveOutOf(list, tableId, objectId, to, drop, scale, newTableId)
        return {
          ...prev,
          nextId: drop?.kind === "pair" ? prev.nextId + 1 : prev.nextId,
          screens: prev.screens.map((screen) => {
            if (screen.id !== currentScreenId) return screen
            if (!parentId) return { ...screen, objects: move(screen.objects) }
            const space = findObjectById(screen.objects, parentId)
            return space ? { ...screen, objects: updateObjectById(screen.objects, parentId, { children: move(space.children ?? []) }) } : screen
          }),
        }
      })
      setEditingContainerId(drop ? (drop.kind === "table" ? drop.tableId : newTableId) : parentId)
      setSelectedObjectIds([objectId])
    },
    [currentScreen.objects, currentScreenId, project.nextId, setProject],
  )

  // Backs the object tree's drag-and-drop (reparent + z-order). The tree
  // already validated the drop against canDropAsChildOf before calling this
  // - this just performs the move. Moving something out of the panel
  // currently open for editing (or moving the tab-control/panel being
  // edited itself) would leave editingContainerId pointing at a now-stale
  // relationship, so clear it defensively; the user can re-open editing via
  // the tab strip if they're still working on that panel.
  const moveObject = useCallback(
    // One object or several - a selection dragged on the canvas or in the
    // object tree moves as a whole, in the order it stood in.
    (objectIds: string | readonly string[], newParentId: string | null, anchor: MoveAnchor) => {
      const ids = typeof objectIds === "string" ? [objectIds] : objectIds
      setProject((prev) => ({
        ...prev,
        screens: prev.screens.map((screen) => {
          if (screen.id !== currentScreenId) return screen
          // Into or out of a group or a panel, an object stays where it is
          // on the screen: its coordinates are rewritten for the new parent's
          // space. A panel only ever reorders within its own switcher.
          let objects = screen.objects
          const movable = movedTogether(objects, ids).filter((id) => canDropAsChildOf(screen.objects, id, newParentId))
          // Out of a table, an object's cell means nothing any more: no
          // table takes a drop here (lib/object-tree.ts canDropAsChildOf).
          for (const objectId of movable) {
            const found = findObjectById(objects, objectId)
            if (found?.properties?.cell) {
              const { cell: _cell, ...properties } = found.properties
              objects = updateObjectById(objects, objectId, { properties })
            }
            const moved = findObjectById(objects, objectId)
            const oldParentId = findParentOf(objects, objectId)?.parent?.id ?? null
            if (moved && moved.type !== "panel" && oldParentId !== newParentId) {
              const from = childOrigin(objects, oldParentId)
              const to = childOrigin(objects, newParentId)
              objects = updateObjectById(objects, objectId, translateObject(moved, from.x - to.x, from.y - to.y))
            }
          }
          return { ...screen, objects: moveObjectsToParent(objects, movable, newParentId, anchor) }
        }),
      }))
      setEditingContainerId(null)
    },
    [currentScreenId],
  )

  const handleZoomChange = useCallback((sliderValue: number) => {
    const zoomLevel = zoomLevels[sliderValue]
    setCanvasZoom(zoomLevel / 100)
  }, [])

  const getCurrentZoomIndex = useCallback(() => {
    const currentZoomPercent = Math.round(canvasZoom * 100)
    const closestIndex = zoomLevels.findIndex((level) => level === currentZoomPercent)
    return closestIndex !== -1 ? closestIndex : 0 // Default to first zoom level (200%)
  }, [canvasZoom])

  const parseSnapGrid = useCallback((snapGridJson: string): SnapGuide[] => {
    try {
      const parsed = JSON.parse(snapGridJson)
      const guides: SnapGuide[] = []

      if (parsed.horizontal && Array.isArray(parsed.horizontal)) {
        parsed.horizontal.forEach((position: number, index: number) => {
          guides.push({
            id: `h-${index}`,
            type: "horizontal",
            position: position,
            visible: true,
          })
        })
      }

      if (parsed.vertical && Array.isArray(parsed.vertical)) {
        parsed.vertical.forEach((position: number, index: number) => {
          guides.push({
            id: `v-${index}`,
            type: "vertical",
            position: position,
            visible: true,
          })
        })
      }

      return guides
    } catch (error) {
      console.error("Invalid snap grid JSON:", error)
      return []
    }
  }, [])

  const currentSnapGuides = parseSnapGrid(project.settings.snapGrid)

  const addAsset = useCallback(
    (asset: ProjectAsset) => {
      console.log(
        "[v0] Current project assets before adding:",
        project.assets.map((a) => ({ id: a.id, name: a.name })),
      )

      setProject((prev) => {
        const updatedProject = {
          ...prev,
          assets: [...prev.assets, asset],
        }
        console.log(
          "[v0] Updated project assets after adding:",
          updatedProject.assets.map((a) => ({ id: a.id, name: a.name })),
        )
        return updatedProject
      })

      setTimeout(() => {
        console.log(
          "[v0] Asset addition completed, current project assets:",
          project.assets.map((a) => ({ id: a.id, name: a.name })),
        )
      }, 100)
    },
    [project.assets],
  )

  const handleCanvasIconClick = useCallback((position: { x: number; y: number }) => {
    setIconClickPosition(position)
    setIconSelectorContext({ type: "canvas" })
    setShowIconSelector(true)
  }, [])

  const handleIconPropertiesIconSelect = useCallback(() => {
    setIconSelectorContext({ type: "icon-properties" })
    setShowIconSelector(true)
  }, [])

  const handleScreenIconSelect = useCallback((screenId: string) => {
    setIconSelectorContext({ type: "screen-icon", screenId })
    setShowIconSelector(true)
  }, [])

  const handleIconSelect = useCallback(
    (assetId: string, iconName: string) => {

      if (iconSelectorContext?.type === "canvas" && iconClickPosition) {
        const newIconObject: Omit<ScreenObject, "id" | "zIndex"> = {
          type: "icon",
          x: Math.round(iconClickPosition.x - 32),
          y: Math.round(iconClickPosition.y - 32),
          width: 64,
          height: 64,
          properties: {
            assetId: assetId,
            iconName: iconName,
            backgroundColor: "transparent",
          },
        }

        // At M where the device gives a scale, centred where it was clicked,
        // like every other new object with a size step (canvas.tsx
        // addInteractionObject).
        const scale = screenTextScale(project, currentScreen)
        const atM = scale ? stepUpdates(newIconObject as ScreenObject, "m", scale.pixelsPerMm, project.fonts) : undefined
        if (atM?.width) {
          newIconObject.x = Math.round(iconClickPosition.x - atM.width / 2)
          newIconObject.y = Math.round(iconClickPosition.y - atM.width / 2)
        }
        addObject(atM ? { ...newIconObject, ...atM } : newIconObject)
        setIconClickPosition(null)
        setActiveTool("select")
      } else if (iconSelectorContext?.type === "live-value-rule" && selectedObject && iconSelectorContext.liveValueId) {
        const { liveValueId, target } = iconSelectorContext
        const icon = { kind: "icon" as const, icon: assetId }
        const liveValues = (selectedObject.properties.liveValues ?? []).map((lv: any) => {
          if (lv.id !== liveValueId) return lv
          if (typeof target === "number") return { ...lv, rules: lv.rules.map((rule: any, i: number) => (i === target ? { ...rule, result: icon } : rule)) }
          if (target === "otherwise") return { ...lv, otherwise: icon }
          if (target === "noValueYet") return { ...lv, noValueYet: icon }
          return lv
        })
        updateObject(selectedObject.id, { properties: { ...selectedObject.properties, liveValues } })
      } else if (iconSelectorContext?.type === "energy-node" && selectedObject && iconSelectorContext.nodeId) {
        const { nodeId } = iconSelectorContext
        const nodes = (selectedObject.properties.nodes ?? []).map((n: any) => (n.id === nodeId ? { ...n, iconAssetId: assetId } : n))
        updateObject(selectedObject.id, { properties: { ...selectedObject.properties, nodes } })
      } else if (iconSelectorContext?.type === "icon-properties" && selectedObject) {
        updateObject(selectedObject.id, {
          properties: {
            ...selectedObject.properties,
            assetId: assetId,
            iconName: iconName,
          },
        })
      } else if (iconSelectorContext?.type === "software-button" && selectedObject) {
        updateObject(selectedObject.id, {
          properties: {
            ...selectedObject.properties,
            iconAssetId: assetId,
          },
        })
      } else if (
        iconSelectorContext?.type === "switch-state" &&
        selectedObject &&
        iconSelectorContext.stateIndex !== undefined
      ) {
        const currentStates = selectedObject.properties.states || []
        const newStates = [...currentStates]
        if (newStates[iconSelectorContext.stateIndex]) {
          const key = iconSelectorContext.slot === "active" ? "activeIconAssetId" : "iconAssetId"
          newStates[iconSelectorContext.stateIndex] = {
            ...newStates[iconSelectorContext.stateIndex],
            [key]: assetId,
          }
          updateObject(selectedObject.id, {
            properties: {
              ...selectedObject.properties,
              states: newStates,
            },
          })
        }
      } else if (iconSelectorContext?.type === "screen-live-rule" && iconSelectorContext.screenId) {
        // A result of a live screen icon: a rule, Otherwise or No value yet.
        const { screenId, target } = iconSelectorContext
        const icon = { kind: "icon" as const, icon: assetId }
        setProject((prev) => ({
          ...prev,
          screens: prev.screens.map((screen) => {
            if (screen.id !== screenId || !screen.iconLive) return screen
            const lv = screen.iconLive
            const iconLive =
              typeof target === "number"
                ? { ...lv, rules: lv.rules.map((rule, i) => (i === target ? { ...rule, result: icon } : rule)) }
                : target === "otherwise"
                  ? { ...lv, otherwise: icon }
                  : target === "noValueYet"
                    ? { ...lv, noValueYet: icon }
                    : lv
            return { ...screen, iconLive }
          }),
        }))
      } else if (iconSelectorContext?.type === "screen-icon" && iconSelectorContext.screenId) {
        const screenId = iconSelectorContext.screenId
        setProject((prev) => ({
          ...prev,
          screens: prev.screens.map((screen) => (screen.id === screenId ? { ...screen, iconAssetId: assetId } : screen)),
        }))
      }

      setIconSelectorContext(null)
      setShowIconSelector(false)
    },
    [iconClickPosition, iconSelectorContext, selectedObject, addObject, updateObject, setProject, project, currentScreen],
  )

  const generateImageHash = useCallback((dataUrl: string): string => {
    let hash = 0
    for (let i = 0; i < dataUrl.length; i++) {
      const char = dataUrl.charCodeAt(i)
      hash = (hash << 5) - hash + char
      hash = hash & hash // Convert to 32-bit integer
    }
    return Math.abs(hash).toString(36)
  }, [])

  const addOrFindAsset = useCallback(
    (file: File, dataUrl: string): Promise<string> => {
      return new Promise((resolve) => {
        const hash = generateImageHash(dataUrl)

        const existingAsset = project.assets.find((asset) => asset.type === "image" && asset.data === dataUrl)

        if (existingAsset) {
          resolve(existingAsset.id)
          return
        }

        const newAsset: ProjectAsset = {
          id: `asset-${project.nextId}`,
          name: file.name,
          type: "image",
          data: dataUrl,
          size: file.size,
        }


        setProject((prev) => ({
          ...prev,
          nextId: prev.nextId + 1, // Increment nextId
          assets: [...prev.assets, newAsset],
        }))

        resolve(newAsset.id)
      })
    },
    [project.assets, generateImageHash, project.nextId],
  )

  const updateScreenColors = useCallback(
    (backgroundColor?: string, gridColor?: string) => {
      setProject((prev) => ({
        ...prev,
        screens: prev.screens.map((screen) =>
          screen.id === currentScreenId ? { ...screen, backgroundColor, gridColor } : screen,
        ),
      }))
    },
    [currentScreenId],
  )

  const incrementNextId = useCallback(() => {
    setProject((prev) => ({
      ...prev,
      nextId: prev.nextId + 1,
    }))
  }, [])

  // calculateTextObjectHeight moved to lib/font-utils.ts

  const handleCreateObject = useCallback(
    (x: number, y: number, width: number, height: number) => {

      if (!width || !height) {
        console.warn("[v0] Width or height is zero, skipping object creation.")
        return
      }

      // The colours a new control starts with: roles of the screen's theme
      // (lib/control-palette.ts ROLE_PALETTE), resolved at draw time for the
      // variant shown and the depth of the device.
      const palette = ROLE_PALETTE

      switch (activeTool) {
        case "text": {
          const selectedFont = project.fonts && project.fonts.length > 0 ? project.fonts[0] : null
          console.log("=== CREATING NEW LABEL ===")
          console.log("Available fonts:", project.fonts?.map(f => ({ id: f.id, name: f.name })))
          console.log("Selected font:", selectedFont ? { id: selectedFont.id, name: selectedFont.name, size: selectedFont.size } : "NONE")
          
          addObject({
            type: "text",
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(Math.abs(width)),
            height: (() => {
              const f = project.fonts && project.fonts[0]
              const fontSize = f?.size || 16
              return calculateTextObjectHeight(fontSize)
            })(),
            properties: {
              text: "New Label",
              fontId: project.fonts && project.fonts.length > 0 ? project.fonts[0].id : undefined,
              fontSize: project.fonts && project.fonts.length > 0 ? project.fonts[0].size : 16,
              textAlign: "left",
              // A label is text on the screen, not a box: no background and no
              // border until someone asks for one (user, 2026-09-25).
              backgroundColor: "transparent",
              borderColor: "transparent",
              textColor: palette.text,
            },
          })
          
          console.log("Label created with fontId:", selectedFont?.id)
          console.log("=== END CREATE LABEL ===\n")
          break
        }
        case "line":
          addObject({
            type: "line",
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(Math.abs(width)),
            height: Math.round(Math.abs(height)),
            properties: {
              strokeColor: palette.stroke,
              strokeWidth: 2,
            },
          })
          break
        case "box":
          addObject({
            type: "box",
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(Math.abs(width)),
            height: Math.round(Math.abs(height)),
            properties: {
              // A panel, as the canvas's own creation path makes it.
              fillColor: palette.track,
              strokeColor: palette.stroke,
              strokeWidth: 2,
            },
          })
          break
        case "icon": {
          const { selectedIconAssetId } = project.settings
          
          // Icons must be square
          const size = Math.max(Math.abs(width), Math.abs(height))

          addObject({
            type: "icon",
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(size),
            height: Math.round(size),
            properties: {
              assetId: selectedIconAssetId || null,
              iconName: "default",
              backgroundColor: "transparent",
            },
          })

          break
        }
        case "gauge":
        case "dial": {
          const smallestFont = project.fonts && project.fonts.length > 0
            ? project.fonts.reduce((smallest, font) => {
                const smallestSize = smallest?.size || Infinity
                const currentSize = font.size || 0
                return currentSize < smallestSize ? font : smallest
              }, project.fonts[0])
            : null

          // Square, like an icon - the ring is inscribed in its box.
          const arcSize = Math.round(Math.max(Math.abs(width), Math.abs(height)))
          addObject({
            type: activeTool,
            x: Math.round(x),
            y: Math.round(y),
            width: arcSize,
            height: arcSize,
            properties: {
              topic: undefined,
              setpointTopic: undefined,
              calibrationPoints: [
                { value: 0, barSizePercent: 0 },
                { value: 100, barSizePercent: 100 },
              ],
              // Half past seven round to half past four - the thermostat
              // shape, 270 degrees with a symmetric gap at the bottom.
              minAngle: 225,
              maxAngle: 135,
              direction: "cw",
              thickness: LEVEL_DEFAULT_THICKNESS,
              displayValue: "value",
              // One colour, like the bar's: the unfilled track is this mixed
              // halfway into what the ring stands on, the handle is this
              // itself, and the ring has no background of its own
              // (docs/2026-09-22-arc-look.md).
              fillColor: palette.fill,
              textColor: palette.textOnFill,
              fontSize: smallestFont?.size || 12,
              fontId: smallestFont?.id,
            },
          })
          break
        }
        case "bar":
        case "slider": {
          // Find the smallest available font
          const smallestFont = project.fonts && project.fonts.length > 0
            ? project.fonts.reduce((smallest, font) => {
                const smallestSize = smallest?.size || Infinity
                const currentSize = font.size || 0
                return currentSize < smallestSize ? font : smallest
              }, project.fonts[0])
            : null
          
          addObject({
            type: activeTool,
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(Math.abs(width)),
            height: Math.round(Math.abs(height)),
            properties: {
              topic: undefined, // Changed from topicId to topic
              direction: "left-to-right", // "left-to-right" | "bottom-to-top" | "right-to-left" | "top-to-bottom"
              calibrationPoints: [
                { value: 0, barSizePercent: 0 },
                { value: 100, barSizePercent: 100 },
              ],
              displayValue: "value", // "value" | "percentage"
              // One colour: the bar's. The track is worked out from it and the
              // screen's background, and there is no box, frame or background
              // of its own (docs/2026-09-19-slider-look.md, decision 12).
              fillColor: palette.fill,
              // Written out rather than left to the default, so the file says
              // how thick the bar is (decision 14).
              // `thickness` on both shapes since 2026-09-22; `barThickness`
              // is still read for what is already written.
              thickness: LEVEL_DEFAULT_THICKNESS,
              textColor: palette.text,
              fontSize: smallestFont?.size || 12,
              fontId: smallestFont?.id,
            },
          })
          break
        }
        case "button":
          addObject({
            type: "button",
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(Math.abs(width)),
            height: Math.round(Math.abs(height)),
            properties: {
              text: "Button",
              iconAssetId: null,
              // Material's tonal button in the palette's colour; everything
              // else about its look follows from those two
              // (docs/2026-09-19-button-look.md).
              buttonStyle: "tonal",
              buttonColor: palette.fill,
              fontId: project.fonts && project.fonts.length > 0 ? project.fonts[0].id : undefined,
              action: { type: "next-screen" } as HardwareButtonAction,
            },
          })
          break
        case "text-field":
          addObject({
            type: "text-field",
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(Math.abs(width)),
            height: Math.round(Math.abs(height)),
            properties: {
              topic: undefined,
              writeTopic: undefined,
              // Home Assistant's own bounds for a text (lib/text-field.ts).
              minLength: 0,
              maxLength: 255,
              fontId: project.fonts && project.fonts.length > 0 ? project.fonts[0].id : undefined,
            },
          })
          break
        case "time-field":
          addObject({
            type: "time-field",
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(Math.abs(width)),
            height: Math.round(Math.abs(height)),
            properties: {
              topic: undefined,
              writeTopic: undefined,
              // Five minutes unless set (tasks/ha-time-plan.md, decision 1).
              minuteStep: 5,
              fontId: project.fonts && project.fonts.length > 0 ? project.fonts[0].id : undefined,
            },
          })
          break
        default:
          console.warn("[v0] Unknown active tool:", activeTool)
      }

      setActiveTool("select")
    },
    [activeTool, addObject, project.settings, project.fonts, setActiveTool],
  )

  const handleManageTopics = useCallback(() => {
    setProjectSettingsTab("topics")
    setShowProjectSettings(true)
  }, [])

  const handleOpenProjectSettings = useCallback((tab: string) => {
    setProjectSettingsTab(tab)
    setShowProjectSettings(true)
  }, [])

  const handleMqttDiscovery = useCallback(() => {
    setShowMqttDiscovery(true)
  }, [])

  // A topic added where it is chosen (components/topic-adder-context.ts):
  // ids as Manage Topics gives them; a name the project has stays as it is.
  const addTopic = useCallback((topic: NewTopic) => {
    setProject((prev) => {
      if (prev.topics.some((t) => t.topic === topic.topic)) return prev
      const id = `topic_${prev.nextId}`
      const added: Topic = {
        ...topic,
        id,
        subtopics: topic.type === "json" ? (topic.subtopics ?? []).map((s, i) => ({ id: `${id}_sub_${i}`, path: s.path, type: s.type })) : undefined,
      }
      return { ...prev, topics: [...prev.topics, added], nextId: prev.nextId + 1 }
    })
  }, [])

  // The Projects panel (docs/2026-09-23-explicit-save.md): open, rename and
  // delete a saved project.

  // Opens a saved project, its newest version, saved. A load: undo starts
  // afresh. Asks about unsaved changes first; the open one is left alone.
  // `fetched` is the project when the caller has read it already (the
  // address's open), so a large one does not come over the wire twice.
  const openSavedProject = useCallback(
    async (name: string, fetched?: SavedProjectRead) => {
      if (save.savedName !== null && sameProjectName(name, save.savedName)) return
      if (!(await confirmLeave())) return
      const read = fetched ?? (await readSavedProject(name))
      if (!("data" in read)) {
        toast({ title: "Could not open", description: couldNotOpen(name, read), variant: "destructive" })
        return
      }
      const data = read.data
      // Migrated like every other door a project comes in through: a version
      // or a draft can predate a migration (colours becoming roles). The
      // saved one too, so an old project does not open as "unsaved" merely
      // because it was migrated.
      const { project: saved, menuGone: savedMenuGone } = migrateOpened(structuredClone(data.project as Project))
      // This browser's draft of it, if there is one, is what opens - shown
      // unsaved against the newest saved version.
      const draft = demo === false ? await getDraft(draftKeyForName(data.name)) : undefined
      const fromDraft = draft ? migrateOpened(structuredClone(draft.project as Project)) : undefined
      const opened: Project = await withCurrentFonts(fromDraft ? { ...fromDraft.project, name: data.name } : saved)
      history.replace(opened)
      if (fromDraft ? fromDraft.menuGone : savedMenuGone) toast({ title: "Screen menu removed", description: SCREEN_MENU_GONE })
      save.markSaved(data.name, saved, data.versionId)
      setCurrentScreenId(firstScreenToOpen(opened.screens)!.id)
      setSelectedObjectIds([])
      setDeviceGateError(null)
      setDeviceStaleWarning(null)
    },
    [save.savedName, save.markSaved, confirmLeave, history.replace, toast, demo],
  )

  // Opens the draft of a project that was never saved, from the list.
  const openUntitledDraft = useCallback(
    async (key: string) => {
      if (save.savedName === null && key === untitledDraftKey && projectOpen) return
      if (!(await confirmLeave())) return
      const draft = await getDraft(key)
      if (!draft) return
      // Migrated like every other door a project comes in through.
      const migrated = migrateOpened(structuredClone(draft.project as Project))
      const { menuGone } = migrated
      const opened = await withCurrentFonts(migrated.project)
      history.replace(opened)
      if (menuGone) toast({ title: "Screen menu removed", description: SCREEN_MENU_GONE })
      save.markUnnamed()
      setUntitledDraftKey(key)
      setCurrentScreenId(firstScreenToOpen(opened.screens)!.id)
      setSelectedObjectIds([])
      setDeviceGateError(null)
      setDeviceStaleWarning(null)
    },
    [save.savedName, save.markUnnamed, untitledDraftKey, projectOpen, confirmLeave, history.replace, toast],
  )

  // The address (docs/2026-09-23-explicit-save.md, "Address"): /projects/<name>
  // opens that project on mount. An unknown name lands on the start page with
  // «No project "…"». Until that first open has run, nothing else shows, so
  // the start page does not flash up first.
  //
  // The demo (hooks/use-demo-mode.ts) opens its start project on the start
  // page's address too, so a visitor never sees the start page; until the
  // server has said whether this is the demo, nothing shows. (`demo` is
  // asked for further up, where the drafts need it.)
  const [phonePage, openAnyway] = useDemoPhonePage()
  // What visitors do, counted without cookie or address (lib/demo-events.ts).
  useDemoTracking(demo, phonePage)
  useEffect(() => {
    if (demo && projectOpen) trackDemo("mode", isPreviewMode ? "preview" : "designer")
  }, [demo, projectOpen, isPreviewMode])
  const previewScreenName = isPreviewMode ? project.screens.find((s) => s.id === previewScreenId)?.name : undefined
  useEffect(() => {
    if (demo && previewScreenName) trackDemo("screen", previewScreenName)
  }, [demo, previewScreenName])
  const [openingInitial, setOpeningInitial] = useState(true)
  const initialToOpen = initialName ?? (demo ? demo.start : undefined)
  useEffect(() => {
    if (demo === null) return
    if (!initialToOpen) {
      setOpeningInitial(false)
      return
    }
    let current = true
    readSavedProject(initialToOpen).then(async (read) => {
      if (!current) return
      if ("data" in read) await openSavedProject(read.data.name, read)
      else setDeviceGateError(couldNotOpen(initialToOpen, read))
      setOpeningInitial(false)
    })
    return () => {
      current = false
    }
    // Once, for the address the page was loaded with, once demo or not is known.
  }, [demo])

  // The demo opens in the preview: a visitor first sees the screens working,
  // and the red switch under the device (DemoModeSwitch) leads to the
  // designer (2026-10-10).
  // Where the red switch goes: from where the canvas says the device ends,
  // measured with the strip shown or not, the switch under the device or in
  // the strip (demoSwitchFloat).
  const [demoSwitchAt, setDemoSwitchAt] = useState<number | null>(null)
  const demoSwitchAtRef = useRef<number | null>(null)
  demoSwitchAtRef.current = demoSwitchAt
  const onDeviceBottom = useCallback((bottom: number, height: number) => {
    const at = demoSwitchFloat(bottom, height, demoSwitchAtRef.current === null)
    setDemoSwitchAt(at === null ? null : Math.round(at))
  }, [])
  const demoPreviewStartedRef = useRef(false)
  useEffect(() => {
    if (!demo || openingInitial || !projectOpen || demoPreviewStartedRef.current) return
    demoPreviewStartedRef.current = true
    enterPreviewMode()
  }, [demo, openingInitial, projectOpen, enterPreviewMode])

  // From then on the address follows the editor: the saved name while a named
  // project is open, the start page's address otherwise. Replaced, never
  // pushed - no navigation, so undo and unsaved changes stay; and no history
  // entries of its own, so Back leaves the designer like any page.
  useEffect(() => {
    if (openingInitial) return
    const target = projectOpen && save.savedName !== null ? `/projects/${encodeURIComponent(save.savedName)}` : "/"
    if (decodeURIComponent(window.location.pathname) !== decodeURIComponent(target)) {
      window.history.replaceState(window.history.state, "", target)
    }
  }, [openingInitial, projectOpen, save.savedName])

  const renameSavedProject = useCallback(
    async (name: string, newName: string) => {
      const res = await fetch(`/api/projects/${encodeURIComponent(name)}/rename`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newName }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? "Renaming failed")
      if (save.savedName !== null && sameProjectName(name, save.savedName)) save.renamed(data.name, data.versionId)
    },
    [save.savedName, save.renamed],
  )

  // The open project cannot be deleted (decided 2026-09-24): open another
  // first. Anything else goes, all its versions with it, once the delete
  // dialog (delete-project-dialog.tsx) is confirmed.
  const deleteSavedProject = useCallback(
    async (name: string, backup: boolean) => {
      if (save.savedName !== null && sameProjectName(name, save.savedName)) {
        toast({
          title: "Could not delete",
          description: `"${save.savedName}" is open. Open another project to delete it.`,
          variant: "destructive",
        })
        throw new Error("open")
      }
      // The backup the delete dialog offers, ticked by default (decided
      // 2026-09-25): the newest version as a project file, before anything
      // goes. If it cannot be made, nothing is deleted.
      if (backup) {
        const read = await readSavedProject(name)
        if (!("data" in read)) throw new Error("The backup could not be downloaded, so nothing was deleted.")
        await downloadEditableProject(read.data.project as Project)
      }
      const res = await fetch(`/api/projects/${encodeURIComponent(name)}`, { method: "DELETE" }).catch(() => null)
      if (!res?.ok) throw new Error(`"${name}" could not be deleted.`)
    },
    [save.savedName, toast],
  )

  // File > New Project and the start page's New Project: after the question
  // for unsaved changes, the New Project dialog (device, then name).
  const [newProjectOpen, setNewProjectOpen] = useState(false)
  const newProject = useCallback(async () => {
    if (await confirmLeave()) setNewProjectOpen(true)
  }, [confirmLeave])

  // The New Project dialog's Create Project: builds a fresh project on the
  // chosen device, saves it under its name as its first version, and opens
  // it, saved. Throws, for the dialog to show, if the device cannot be
  // loaded or the name is taken meanwhile.
  const handleCreateProjectWithDevice = useCallback(async (ddfPath: string, name: string, templateName?: string) => {
    const fields = await loadDeviceDescriptionByPath(ddfPath)
    // A template chosen (lib/templates.ts): loaded before anything is made.
    let template: Template | null = null
    if (templateName) {
      const res = await fetch(`/api/templates/${encodeURIComponent(templateName)}`)
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Could not load the template "${templateName}"`)
      template = (await res.json()).template
    }
    let fresh: Project = {
      ...createDefaultProject(),
      name,
      screenWidth: fields.screenWidth,
      screenHeight: fields.screenHeight,
      adornment: fields.adornment,
      adornmentDrawingArea: fields.adornmentDrawingArea,
      hardwareButtons: fields.hardwareButtons,
      fonts: fields.fonts,
      embeddedDdfZipBase64: fields.ddfZipBase64,
    }
    fresh.settings = {
      ...fresh.settings,
      colorDepth: fields.colorDepth,
      deviceId: fields.deviceId,
      deviceName: fields.deviceName,
      devicePlatform: fields.devicePlatform,
      supportedObjectTypes: fields.supportedObjectTypes,
      deviceActions: fields.deviceActions,
      supportedFeatures: fields.supportedFeatures,
      deviceTopics: fields.deviceTopics,
      ddfHash: fields.ddfHash,
      // Was previously never set from the device at all - every touch-
      // capable device (including the existing m5dial) required manually
      // re-checking this in Project Settings before the Button tool
      // appeared, even though the DDF already says the device supports it.
      supportsSoftwareButtons: declaresTouch(fields.supportedObjectTypes),
      needsPageIconsInSize: fields.needsPageIconsInSize,
      pixelsPerMm: fields.pixelsPerMm,
      typographies: fields.typographies,
      screenShape: fields.screenShape,
      screenMotion: fields.screenMotion,
      popupCloseRadius: fields.popupCloseRadius,
    }
    // The master starts in the first theme made for the device's depth -
    // Paper on the PaperS3 (lib/themes.ts themesFor).
    fresh.screens = fresh.screens.map((screen) =>
      screen.isMaster ? { ...screen, themeId: defaultThemeIdFor(fields.colorDepth) } : screen,
    )
    // Its screens, topics, icons and settings over the device's own.
    // Its screens brought to the current form, as a project's are on load.
    if (template) {
      fresh = withTemplate(fresh, template)
      migrateToAreas(fresh)
    }
    const created = await createProjectOnServer(name, fresh)
    const stored: Project = { ...fresh, name: created.name }
    history.replace(stored)
    save.markSaved(created.name, stored, created.versionId)
    // The regular screen, not the master - a fresh project should open on
    // something the user actually edits day-to-day.
    setCurrentScreenId(firstScreenToOpen(stored.screens)!.id)
    setSelectedObjectIds([])
    setDeviceGateError(null)
    setDeviceStaleWarning(null)
  }, [history.replace, save.markSaved])

  // Checked before any other field of an uploaded project.json is read -
  // an unrecognized file format can't be trusted to have any of the
  // fields below mean what this app expects them to mean. Only a newer
  // *major* is rejected: a newer minor is additive and readable by
  // construction, and an older one is readable too (whether it also wants
  // a migration is a separate question - docs/nested-provenance.md's
  // "Upgrade scripts" - and no major has happened yet, so none exists).
  const validateProjectSchemaVersion = (data: any) => {
    assertReadableGeneration(data?.systemGeneration, "project file")
  }

  // Zip-building itself lives in lib/project-zip.ts's buildEditableProjectZip()
  // (extracted 2026-08-15) so buildDeviceProjectZip() can embed this exact
  // same artifact into a device export as _source/project.zip - the two
  // must never drift into producing subtly different project.json shapes.
  const downloadProject = useCallback(async () => {
    try {
      await downloadEditableProject(project)
      trackDemo("download")
    } catch (error) {
      console.error("[v0] Error downloading project:", error)
    }
  }, [project])

  // Extracted out of uploadProject (2026-08-15) so the "Recover project
  // from device" flow (startup-device-gate.tsx, via a synthetic File built
  // from GET /recovery-project's bytes) can drive the exact same parsing/
  // device-resolution logic a real file-picker upload does, without
  // needing a <input type=file> or a user click - both callers share this
  // one implementation rather than risking the two drifting apart.
  const processUploadedProjectFile = useCallback(async (file: File) => {
        try {
          let projectData: any
          // Whether the screen menu went on the way in (lib/screen-menu.ts).
          let menuGone = false
          let loadedAssets: ProjectAsset[] = []
          let loadedFonts: ProjectFont[] = []
          // Read back from _source/ddf.zip below if the uploaded zip has
          // one - stays undefined for the bare-.json recovery branch (no
          // zip container to hold it) and for projects saved before this
          // field existed, same "undefined = predates this" convention as
          // everywhere else in this file.
          let embeddedDdfZipBase64: string | undefined = undefined

          if (file.name.toLowerCase().endsWith(".json")) {
            // Last-resort device recovery (2026-08-02): a bare project.json
            // pulled from a device's own GET /api/project (see the
            // firmware's UnifiedConfigurator::handleProjectDownload) - no
            // assets/fonts folder to draw on, since the device only ever
            // stored the rasterized PBM/BDF form, not the original SVGs.
            // Every object/topic/position still comes back; icon/font
            // *references* stay as bare IDs pointing at nothing until
            // manually re-added - better than losing the whole project.
            // The generation first: a file from a newer major is refused as
            // that, not as whatever its colours look like to this reader.
            projectData = JSON.parse(await file.text())
            validateProjectSchemaVersion(projectData)
            ;({ project: projectData, menuGone } = migrateOpened(projectData))
          } else {
            // Import JSZip for extracting the zip file
            const JSZip = (await import("jszip")).default
            const zip = new JSZip()

            // Load the zip file
            let zipContent = await zip.loadAsync(file)

            // A device export (Export Project, or a deploy saved from the
            // wire) carries the editable project one level in, as
            // _source/project.zip (lib/project-zip.ts buildDeviceProjectZip).
            // An editable project never has that entry, so its presence says
            // which file this is: open the project inside, as recovery does.
            // Its own project.json is the device's model and opens as nothing.
            const embeddedProjectEntry = zipContent.file("_source/project.zip")
            if (embeddedProjectEntry) {
              zipContent = await new JSZip().loadAsync(await embeddedProjectEntry.async("uint8array"))
            }

            // Extract project.json
            const projectJsonFile = zipContent.file("project.json")
            if (!projectJsonFile) {
              throw new Error("project.json not found in zip file")
            }

            const projectJsonContent = await projectJsonFile.async("text")
            projectData = JSON.parse(projectJsonContent)
            // A device export from before it carried the project (2026-08-15).
            if (!embeddedProjectEntry && "exportColorDepth" in projectData) {
              throw new Error(
                "This file is a device export (Export Project) and does not contain the editable project. " +
                  "Open a file from Download Project instead.",
              )
            }
            validateProjectSchemaVersion(projectData)
            ;({ project: projectData, menuGone } = migrateOpened(projectData))

            // Read the embedded DDF back as an opaque blob (zip-in-zip,
            // never unpacked) - round-trips it through save/load so it
            // isn't silently dropped on the next download.
            const embeddedDdfEntry = zipContent.file("_source/ddf.zip")
            if (embeddedDdfEntry) {
              embeddedDdfZipBase64 = await embeddedDdfEntry.async("base64")
            }

            // Extract assets from the assets folder
            const assetsFolder = zipContent.folder("assets")

            if (assetsFolder && projectData.assets) {

              // Process each asset from the project data
              for (const assetData of projectData.assets) {
                if (assetData.path && assetData.path.startsWith("assets/")) {
                  const fileName = assetData.path.replace("assets/", "")
                  const zipEntry = assetsFolder.file(fileName)

                  if (zipEntry) {
                    // Get file extension to determine MIME type
                    const extension = fileName.split(".").pop()?.toLowerCase()
                    let mimeType = "application/octet-stream"

                    if (extension === "svg") {
                      mimeType = "image/svg+xml"
                    } else if (extension === "png") {
                      mimeType = "image/png"
                    } else if (extension === "jpg" || extension === "jpeg") {
                      mimeType = "image/jpeg"
                    } else if (extension === "gif") {
                      mimeType = "image/gif"
                    } else if (extension === "webp") {
                      mimeType = "image/webp"
                    } else if (extension === "bmp") {
                      mimeType = "image/bmp"
                    } else if (extension === "tiff") {
                      mimeType = "image/tiff"
                    }

                    // Read the file content as base64
                    const fileContent = await zipEntry.async("base64")
                    const dataUrl = `data:${mimeType};base64,${fileContent}`

                    // Create the asset with the original data format
                    const asset: ProjectAsset = {
                      id: assetData.id,
                      name: assetData.name,
                      type: assetData.type,
                      data: dataUrl,
                      size: assetData.size,
                    }

                    loadedAssets.push(asset)
                  } else {
                    console.warn("[v0] Asset file not found in zip:", fileName)
                  }
                }
              }
            }

            const fontsFolder = zipContent.folder("fonts")

            if (fontsFolder && projectData.fonts) {

              for (const fontData of projectData.fonts) {
                if (fontData.path && fontData.path.startsWith("fonts/")) {
                  const fileName = fontData.path.replace("fonts/", "")
                  const zipEntry = fontsFolder.file(fileName)

                  if (zipEntry) {
                    // Read the BDF file content as text
                    const bdfContent = await zipEntry.async("text")

                    // Create the font with the BDF model
                    const font: ProjectFont = {
                      id: fontData.id,
                      name: fontData.name,
                      displayName: fontData.displayName,
                      path: fontData.path,
                      size: fontData.size,
                      data: bdfContent,
                      internalName: fontData.internalName,
                      ascent: fontData.ascent,
                      descent: fontData.descent,
                      family: fontData.family,
                      weight: fontData.weight,
                    }

                    loadedFonts.push(font)
                  } else {
                    console.warn("[v0] Font file not found in zip:", fileName)
                  }
                }
              }
            }
          }

          // Restore the project data with loaded assets and fonts
          const restoredProject: Project = {
            ...projectData,
            assets: loadedAssets,
            fonts: loadedFonts,
            hardwareButtons: projectData.hardwareButtons || [], // Ensure hardware buttons are preserved
            embeddedDdfZipBase64,
            // A file's projectId (written 2026-08-02 to 2026-09-24) is
            // dropped: a file from outside becomes part of a project on the
            // server only by being saved under its name
            // (docs/2026-09-23-explicit-save.md).
            settings: { ...projectData.settings, projectId: undefined },
          }

          // Recalculate heights for text objects to ensure proper line height
          restoredProject.screens.forEach(screen => {
            screen.objects.forEach(obj => {
              if (obj.type === "text") {
                const fontMeta = loadedFonts.find(f => f.id === obj.properties.fontId)
                const fontSize = fontMeta?.size || obj.properties.fontSize || 16
                obj.height = calculateTextObjectHeight(fontSize)
              }
            })
            
            // Sort objects by drawing order
            screen.objects = sortObjectsByDrawingOrder(screen.objects)
          })

          // Every project must reference a device. Fall 1 (docs/nested-
          // provenance.md's "Version compatibility"): a project carrying
          // its own embedded DDF (_source/ddf.zip, read back above) is
          // self-contained and opens from that alone, regardless of what
          // this instance happens to curate - no re-resolve, no
          // instance-availability check, no staleness concern. Only a
          // project saved before that field existed falls back to
          // resolving against this instance's public/ddf/, same as before.
          const deviceId = restoredProject.settings?.deviceId
          if (!deviceId) {
            const msg = "This project has no device configured and cannot be opened."
            setDeviceGateError(msg)
            toast({ title: "No device configured", description: msg, variant: "destructive" })
            return
          }

          let finalProject: Project = restoredProject

          if (restoredProject.embeddedDdfZipBase64) {
            const fields = await resolveDeviceFromEmbeddedDdf(restoredProject.embeddedDdfZipBase64)
            const rotated = resolveRotatedScreenSize(fields, restoredProject.settings?.rotation ?? 0)
            if (rotated.rotationWasReset) {
              toast({
                title: "Rotation reset",
                description: `This device no longer supports ${restoredProject.settings?.rotation}° rotation - reset to 0°.`,
              })
            }
            finalProject = {
              ...restoredProject,
              screenWidth: rotated.screenWidth,
              screenHeight: rotated.screenHeight,
              adornment: fields.adornment,
              adornmentDrawingArea: fields.adornmentDrawingArea,
              hardwareButtons: fields.hardwareButtons,
              fonts: fields.fonts,
              settings: {
                ...restoredProject.settings,
                colorDepth: fields.colorDepth,
                deviceId: fields.deviceId,
                deviceName: fields.deviceName,
                devicePlatform: fields.devicePlatform,
                supportedObjectTypes: fields.supportedObjectTypes,
                deviceActions: fields.deviceActions,
                supportedFeatures: fields.supportedFeatures,
                deviceTopics: fields.deviceTopics,
                ddfHash: fields.ddfHash,
                rotation: rotated.rotation,
                needsPageIconsInSize: fields.needsPageIconsInSize,
                pixelsPerMm: fields.pixelsPerMm,
                typographies: fields.typographies,
                screenShape: fields.screenShape,
                screenMotion: fields.screenMotion,
                popupCloseRadius: fields.popupCloseRadius,
              },
            }
            setDeviceStaleWarning(null)
          } else {
            const resolution = await resolveDeviceForProject(deviceId, restoredProject.settings?.deviceName)

            if (!resolution.ok) {
              // The device isn't available on this instance, but the
              // project file already carries a copy of its screen/font/
              // adornment data (the old, denormalized-fields fallback,
              // predating embeddedDdfZipBase64) - open with that instead
              // of hard-blocking, so projects stay portable between
              // instances. Surface this clearly rather than silently
              // risking stale/out-of-sync device data.
              const msg = `Device "${resolution.deviceName || resolution.deviceId}" (${resolution.deviceId}) is not available on this instance. Opened using the device data saved in the project file, which may be out of date - add its Device Description File to public/ddf/ to sync it.`
              setDeviceStaleWarning(msg)
              toast({ title: "Device not available on this instance", description: msg })
            } else {
              const { fields } = resolution
              const rotated = resolveRotatedScreenSize(fields, restoredProject.settings?.rotation ?? 0)
              if (rotated.rotationWasReset) {
                toast({
                  title: "Rotation reset",
                  description: `This device no longer supports ${restoredProject.settings?.rotation}° rotation - reset to 0°.`,
                })
              }
              finalProject = {
                ...restoredProject,
                screenWidth: rotated.screenWidth,
                screenHeight: rotated.screenHeight,
                adornment: fields.adornment,
                adornmentDrawingArea: fields.adornmentDrawingArea,
                hardwareButtons: fields.hardwareButtons,
                fonts: fields.fonts,
                embeddedDdfZipBase64: fields.ddfZipBase64,
                settings: {
                  ...restoredProject.settings,
                  colorDepth: fields.colorDepth,
                  deviceId: fields.deviceId,
                  deviceName: fields.deviceName,
                  devicePlatform: fields.devicePlatform,
                  supportedObjectTypes: fields.supportedObjectTypes,
                  deviceActions: fields.deviceActions,
                  supportedFeatures: fields.supportedFeatures,
                  deviceTopics: fields.deviceTopics,
                  ddfHash: fields.ddfHash,
                  rotation: rotated.rotation,
                  needsPageIconsInSize: fields.needsPageIconsInSize,
                  pixelsPerMm: fields.pixelsPerMm,
                  typographies: fields.typographies,
                  screenShape: fields.screenShape,
                  popupCloseRadius: fields.popupCloseRadius,
                },
              }
              setDeviceStaleWarning(null)
            }
          }

          // Update the project state. Rounded on the way in (see
          // lib/integer-geometry.ts): a file saved before the editor
          // rounded still holds fractions, and until they are gone the
          // canvas draws every 1px edge on a .5 boundary as two half-lit
          // pixel columns - blurry here long before it is a misplaced
          // object on a device.
          // Styled objects take the fonts of the device as it is now - a new
          // DDF may have come with it (docs/2026-09-30-size-scale.md).
          finalProject = await withCurrentFonts(resolveScale(finalProject))
          history.replace(withIntegerProjectGeometry(finalProject))
          if (menuGone) toast({ title: "Screen menu removed", description: SCREEN_MENU_GONE })
          save.markUnnamed()
          setUntitledDraftKey(newUntitledDraftKey())
          setDeviceGateError(null)

          // Opens on the first main screen - not a master, not a popup.
          const first = firstScreenToOpen(finalProject.screens)
          if (first) setCurrentScreenId(first.id)

          // Clear selection
          setSelectedObjectIds([])

        } catch (error) {
          console.error("[v0] Error uploading project:", error)
          alert("Error uploading project: " + (error as Error).message)
        }
  }, [history.replace, save.markUnnamed])

  const uploadProject = useCallback(() => {
    try {
      const input = document.createElement("input")
      input.type = "file"
      input.accept = ".zip,.json"
      input.style.display = "none"
      input.onchange = (event) => {
        const file = (event.target as HTMLInputElement).files?.[0]
        if (file) {
          trackDemo("upload")
          processUploadedProjectFile(file)
        }
      }
      document.body.appendChild(input)
      input.click()
      document.body.removeChild(input)
    } catch (error) {
      console.error("[v0] Error creating upload dialog:", error)
    }
  }, [processUploadedProjectFile])

  const handleCopy = useCallback(() => {
    // selectedObjects already resolves ids recursively (findObjectById) -
    // re-filtering currentScreen.objects here (flat, top-level only, like
    // this used to) would silently find nothing for a selection nested
    // inside a tab-control's panel, leaving the clipboard empty with no
    // indication why (2026-07-26 finding: reported as "Paste" being
    // impossible to choose after copying a control from one tab and
    // switching to another - the copy itself had already failed).
    //
    // Kept at their place on the screen rather than in their parent's
    // space, so a copy from inside a group pastes where it was seen, into
    // whatever container is open when it is pasted. A panel stays as it
    // is: it only ever fills its switcher.
    if (selectedObjects.length > 0) {
      const copied = selectedObjects.map((obj) => {
        if (obj.type === "panel") return obj
        const origin = childOrigin(currentScreen.objects, findParentOf(currentScreen.objects, obj.id)?.parent?.id ?? null)
        return translateObject(obj, origin.x, origin.y)
      })
      setClipboard(copied)
      // And onto the system's clipboard, with what the objects need, for a
      // paste in another tab or designer (2026-10-11). From a key, the
      // browser's own copy event that follows takes it; from the menu, this.
      const text = packClipboard(project, { objects: copied }, clipboardToken.current)
      lastCopyText.current = { text, at: Date.now() }
      copyText(text)
    }
  }, [selectedObjects, currentScreen.objects, project])

  // Cut: copied, then gone from the screen - in one step, so one undo brings
  // all of it back (reported 2026-10-03: Ctrl+X did nothing).
  const handleCut = useCallback(() => {
    if (selectedObjects.length === 0) return
    handleCopy()
    const ids = selectedObjectIds
    setProject((prev) => ({
      ...prev,
      screens: prev.screens.map((screen) =>
        screen.id === currentScreenId ? { ...screen, objects: deleteObjects(screen.objects, ids, layoutScaleOf(prev)) } : screen,
      ),
    }))
    setSelectedObjectIds([])
  }, [selectedObjects, selectedObjectIds, handleCopy, currentScreenId, setProject])

  // Everything at the level being worked on: inside an open panel or group,
  // its objects, else the screen's.
  const handleSelectAll = useCallback(() => {
    const container = editingContainerId ? findObjectById(currentScreen.objects, editingContainerId) : null
    const allObjectIds = (container ? (container.children ?? []) : currentScreen.objects).map((obj) => obj.id)
    setSelectedObjectIds(allObjectIds)
  }, [currentScreen.objects, editingContainerId])

  // `foreign`: a copy from another tab or designer, off the system's
  // clipboard - what it needs comes into the project with it, and it lands
  // where it was on the screen it came from.
  const handlePaste = useCallback((foreign?: ClipboardPayload) => {
    const source = foreign ? (foreign.objects ?? []) : clipboard
    if (source.length === 0) return

    // Paste targets whatever panel or group is currently open for editing
    // (if any), not always the screen's top level - otherwise duplicating a
    // control from one tab-control panel into another (copy in panel 1,
    // switch to panel 2, paste) would silently land the copy outside the
    // tab-control entirely instead of where the user was actually working
    // (2026-07-26 finding). What a group cannot hold (a switcher) goes to
    // the screen instead.
    // A table put together by snapping takes nothing but through a cell: with
    // one open, the copy goes where the table stands, and that is open
    // afterwards (docs/2026-10-09-snap-tables.md, Task 6).
    const openRaw = editingContainerId ? findObjectById(currentScreen.objects, editingContainerId) : null
    const leavesTable = isSnapTable(openRaw)
    const openContainer = leavesTable ? (findParentOf(currentScreen.objects, openRaw!.id)?.parent ?? null) : openRaw
    const fitsOpenContainer = !isGroup(openContainer) || source.every((obj) => obj.type !== "switcher" && obj.type !== "panel")
    const targetParentId = openContainer && fitsOpenContainer ? openContainer.id : null
    const siblings = targetParentId
      ? (findObjectById(currentScreen.objects, targetParentId)?.children ?? [])
      : currentScreen.objects
    const origin = childOrigin(currentScreen.objects, targetParentId)
    const pastedIds: string[] = []

    // flushSync: the pasted ids are known once the updater has run (see addObjects).
    flushSync(() => setProject((before) => {
      let prev = before
      let objects = source
      if (foreign) {
        const merged = mergeNeeds(before, foreign)
        prev = merged.project
        objects = objectsFromClipboard(foreign, merged.rename)
      }
      let currentNextId = prev.nextId
      pastedIds.length = 0
      const pastedObjects: ScreenObject[] = []

      objects.forEach((obj) => {
        // A new id for the object and for everything inside it - a pasted
        // switcher's panels and a pasted group's children too. Only the
        // object itself got one until 2026-09-29, so a copy and its original
        // shared their inner ids and selecting one selected both.
        const fresh = withFreshIds(obj, currentNextId)
        currentNextId = fresh.nextId
        // 20 pixels right and down of the original, in the space of where
        // it lands.
        const offset = foreign ? 0 : 20
        const shift = obj.type === "panel" ? { x: offset, y: offset } : { x: offset - origin.x, y: offset - origin.y }
        const moved = translateObject(fresh.object, shift.x, shift.y)
        // Copied out of a table, an object pastes free: its cell means
        // nothing where it lands. What a copied table holds keeps its cells.
        const { cell: _cell, ...uncelled } = moved.properties ?? {}
        const newObject: ScreenObject = {
          ...moved,
          ...(!moved.properties?.cell ? {} : { properties: uncelled }),
          zIndex: Math.max(...siblings.map((o) => o.zIndex), 0) + pastedObjects.length + 1,
        }
        pastedObjects.push(newObject)
        pastedIds.push(newObject.id)
      })

      return {
        ...prev,
        nextId: currentNextId, // Update nextId after creating all pasted objects
        screens: prev.screens.map((screen) => {
          if (screen.id !== currentScreenId) return screen
          if (targetParentId) {
            let newObjects = screen.objects
            for (const obj of pastedObjects) {
              newObjects = insertObjectIntoParent(newObjects, targetParentId, obj)
            }
            return { ...screen, objects: newObjects }
          }
          return { ...screen, objects: sortObjectsByDrawingOrder([...screen.objects, ...pastedObjects]) }
        }),
      }
    }))
    if (leavesTable) setEditingContainerId(targetParentId)
    // Select the pasted objects
    setSelectedObjectIds([...pastedIds])
    if (foreign) madeFor(foreign)
  }, [clipboard, currentScreen.objects, currentScreenId, editingContainerId, setProject])

  // Paste Above, Below, Left, Right (lib/paste-beside.ts): the one object on
  // the clipboard snapped beside the one chosen, in one step. The table it
  // stands in is open afterwards, the pasted object chosen, as after
  // snapping by carrying.
  const handlePasteBeside = useCallback(
    (side: SnapSide) => {
      if (selectedObjectIds.length !== 1 || !canPasteBeside(currentScreen.objects, selectedObjectIds[0], clipboard)) return
      const targetId = selectedObjectIds[0]
      let done: { tableId: string; pastedId: string } | null = null
      flushSync(() =>
        setProject((prev) => {
          const screen = prev.screens.find((s) => s.id === currentScreenId)
          if (!screen) return prev
          const fresh = withFreshIds(clipboard[0], prev.nextId)
          const newTableId = `obj-${fresh.nextId}`
          const result = pasteBeside(screen.objects, targetId, fresh.object, side, layoutScaleOf(prev), newTableId)
          if (!result) return prev
          done = { tableId: result.tableId, pastedId: fresh.object.id }
          return {
            ...prev,
            nextId: fresh.nextId + 1,
            screens: prev.screens.map((s) => (s.id === currentScreenId ? { ...s, objects: result.objects } : s)),
          }
        }),
      )
      const placed = done as { tableId: string; pastedId: string } | null
      if (!placed) return
      setEditingContainerId(placed.tableId)
      setSelectedObjectIds([placed.pastedId])
    },
    [selectedObjectIds, currentScreen.objects, clipboard, currentScreenId, setProject],
  )

  // Paste Replace (lib/paste-beside.ts): the clipboard's one object where
  // the one chosen was - its cell, or its place and Dock - and that one
  // gone, in one step. The pasted one is chosen afterwards.
  const handlePasteReplace = useCallback(() => {
    if (selectedObjectIds.length !== 1 || !canPasteReplacing(currentScreen.objects, selectedObjectIds[0], clipboard)) return
    const targetId = selectedObjectIds[0]
    let pastedId: string | null = null
    flushSync(() =>
      setProject((prev) => {
        const screen = prev.screens.find((s) => s.id === currentScreenId)
        if (!screen) return prev
        const fresh = withFreshIds(clipboard[0], prev.nextId)
        const result = pasteReplacing(screen.objects, targetId, fresh.object)
        if (!result) return prev
        pastedId = fresh.object.id
        return { ...prev, nextId: fresh.nextId, screens: prev.screens.map((s) => (s.id === currentScreenId ? { ...s, objects: result } : s)) }
      }),
    )
    if (pastedId) setSelectedObjectIds([pastedId])
  }, [selectedObjectIds, currentScreen.objects, clipboard, currentScreenId, setProject])

  // What the right-click menus of the canvas and of the object list offer.
  const editMenu: EditMenuActions = {
    hasSelection: selectedObjectIds.length > 0,
    hasClipboard: clipboard.length > 0,
    onCopy: handleCopy,
    onCut: handleCut,
    onPaste: () => handlePaste(),
    onPasteBeside: handlePasteBeside,
    canPasteBeside: selectedObjectIds.length === 1 && canPasteBeside(currentScreen.objects, selectedObjectIds[0], clipboard),
    onPasteReplace: handlePasteReplace,
    canPasteReplace: selectedObjectIds.length === 1 && canPasteReplacing(currentScreen.objects, selectedObjectIds[0], clipboard),
  }

  // A copy made for a screen of another size is pasted as it is; say so.
  const madeFor = useCallback(
    (payload: ClipboardPayload) => {
      if (payload.screenWidth === project.screenWidth && payload.screenHeight === project.screenHeight) return
      toast({
        title: "Made for another screen",
        description: `It was made for ${payload.screenWidth} × ${payload.screenHeight}, this screen is ${project.screenWidth} × ${project.screenHeight}. Move and size it to fit.`,
      })
    },
    [project.screenWidth, project.screenHeight, toast],
  )

  // A screen onto the system's clipboard, with everything it needs, to paste
  // with Ctrl+V into this project or another (2026-10-11): the demo's pages
  // into a van's own project.
  const handleCopyScreen = useCallback(
    (screenId: string) => {
      const screen = project.screens.find((s) => s.id === screenId)
      if (!screen) return
      if (!copyText(packClipboard(project, { screen }, clipboardToken.current))) {
        toast({ title: "Not copied", description: "The browser did not let the screen onto the clipboard.", variant: "destructive" })
        return
      }
      if (demo) trackDemo("copy", `screen:${screen.name}`)
      toast({ title: `«${screen.name}» copied`, description: "Paste it with Ctrl+V, into this project or another designer's." })
    },
    [project, toast, demo],
  )

  // A copied screen pasted: after the one open, and opened.
  const handlePasteScreen = useCallback(
    (payload: ClipboardPayload) => {
      const { project: next, screen } = pasteScreen(project, payload, currentScreenId)
      setProject(next)
      setSelectedObjectIds([])
      setEditingContainerId(null)
      setCurrentScreenId(screen.id)
      madeFor(payload)
    },
    [project, currentScreenId, setProject, madeFor],
  )

  // The browser's copy and cut events after Ctrl+C and Ctrl+X: the objects
  // copied by that same key onto the system's clipboard, unless a field has
  // the focus.
  useEffect(() => {
    const onCopy = (event: ClipboardEvent) => {
      const active = document.activeElement
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement ||
        (active as HTMLElement | null)?.isContentEditable
      )
        return
      const last = lastCopyText.current
      if (!last || Date.now() - last.at > 1000 || !event.clipboardData) return
      event.clipboardData.setData("text/plain", last.text)
      event.preventDefault()
    }
    document.addEventListener("copy", onCopy)
    document.addEventListener("cut", onCopy)
    return () => {
      document.removeEventListener("copy", onCopy)
      document.removeEventListener("cut", onCopy)
    }
  }, [])

  // Ctrl+V: the system's clipboard decides. A screen copied anywhere becomes
  // a new screen; objects copied in another tab come with what they need;
  // this tab's own copy, or any other text, pastes what this tab copied. The
  // browser's own paste event, not the key: it carries the clipboard on any
  // page, plain http included, without asking.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (isPreviewMode || !projectOpen) return
      const active = document.activeElement
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement ||
        (active as HTMLElement | null)?.isContentEditable
      )
        return
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      const payload = unpackClipboard(event.clipboardData?.getData("text/plain"))
      // «Manage Screens» shows no screen's objects: only a screen goes in.
      if (manageScreensOpen && !payload?.screen) return
      if (payload?.screen) {
        event.preventDefault()
        handlePasteScreen(payload)
      } else if (payload?.objects && payload.token !== clipboardToken.current) {
        event.preventDefault()
        handlePaste(payload)
      } else if (clipboard.length > 0) {
        event.preventDefault()
        handlePaste()
      }
    }
    document.addEventListener("paste", onPaste)
    return () => document.removeEventListener("paste", onPaste)
  }, [isPreviewMode, projectOpen, clipboard, handlePaste, handlePasteScreen, manageScreensOpen])

  // Ctrl+G: the selection becomes one group, in the place of its frontmost
  // object, and the group is what is selected afterwards. One setProject, so
  // one undo step.
  const groupSelection = useCallback(() => {
    const refusal = groupRefusal(currentScreen.objects, selectedObjectIds)
    if (refusal) {
      if (refusal !== "too-few") {
        toast({
          title: "Cannot group these objects",
          description:
            refusal === "different-parents"
              ? "Only objects in the same place can be grouped - not some inside a panel or group and some outside it."
              : "A switcher and its panels cannot go into a group.",
        })
      }
      return
    }
    const ids = [...selectedObjectIds]
    const created: string[] = []
    // flushSync: the group's id is known once the updater has run (see addObjects).
    flushSync(() => setProject((prev) => {
      created.length = 0
      const screen = prev.screens.find((sc) => sc.id === currentScreenId)
      if (!screen) return prev
      const groupId = `obj-${prev.nextId}`
      const objects = groupObjects(screen.objects, ids, groupId)
      if (!objects) return prev
      created.push(groupId)
      return {
        ...prev,
        nextId: prev.nextId + 1,
        screens: prev.screens.map((sc) => (sc.id === currentScreenId ? { ...sc, objects } : sc)),
      }
    }))
    if (created.length > 0) setSelectedObjectIds([...created])
  }, [currentScreen.objects, currentScreenId, selectedObjectIds, setProject, toast])

  // Ctrl+U (or Ctrl+Shift+G): every selected group dissolved where it is, its objects
  // kept where they are on the screen - and selected.
  const ungroupSelection = useCallback(() => {
    const groupIds = selectedObjectIds.filter((id) => isGroup(findObjectById(currentScreen.objects, id)))
    if (groupIds.length === 0) return
    const released: string[] = []
    // flushSync: the released ids are known once the updater has run (see addObjects).
    flushSync(() => setProject((prev) => {
      released.length = 0
      const screen = prev.screens.find((sc) => sc.id === currentScreenId)
      if (!screen) return prev
      let objects = screen.objects
      for (const id of groupIds) {
        const result = ungroupObject(objects, id)
        if (!result) continue
        objects = result.objects
        released.push(...result.childIds)
      }
      return { ...prev, screens: prev.screens.map((sc) => (sc.id === currentScreenId ? { ...sc, objects } : sc)) }
    }))
    const others = selectedObjectIds.filter((id) => !groupIds.includes(id))
    setSelectedObjectIds([...others, ...released])
  }, [currentScreen.objects, currentScreenId, selectedObjectIds, setProject])

  const canGroupSelection = groupRefusal(currentScreen.objects, selectedObjectIds) === null
  const canUngroupSelection = selectedObjectIds.some((id) => isGroup(findObjectById(currentScreen.objects, id)))

  // Out of the group being edited, one level: the group itself selected, and
  // the panel or group around it open if there is one. Escape does it, as a
  // click beside the group does on the canvas.
  const leaveEditedGroup = useCallback(() => {
    const group = editingContainerId ? findObjectById(currentScreen.objects, editingContainerId) : null
    // A table put together by snapping is left as a group is
    // (docs/2026-10-09-snap-tables.md): its object -> the table -> nothing.
    if (!group || !(isGroup(group) || isSnapTable(group))) return false
    setEditingContainerId(containerOf(currentScreen.objects, group.id))
    setSelectedObjectIds([group.id])
    return true
  }, [currentScreen.objects, editingContainerId])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // CTRL+S / CMD+S saves (docs/2026-09-23-explicit-save.md) - also from
      // inside a field, and never the browser's own "save page". In preview
      // too: saving does not change the project.
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") {
        event.preventDefault()
        if (!projectOpen) return
        // The demo saves nothing (docs/2026-10-09-demo-instance.md).
        if (demo) {
          demoRefuses("save")
          return
        }
        if (event.shiftKey) handleSaveAs()
        else void handleSave()
        return
      }
      // «Manage Screens» covers the canvas: the keys for objects would work
      // on a screen out of sight. Undo and redo still do.
      const undoKey = (event.ctrlKey || event.metaKey) && !event.altKey && ["z", "y"].includes(event.key.toLowerCase())
      if (manageScreensOpen && !undoKey) return
      // Check for CTRL+C or CMD+C (Mac)
      // Not prevented: the browser's copy or cut event that follows puts
      // the copy onto the system's clipboard (the listener below). Chrome
      // starts no copy of its own while the key's is under way.
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
        // Only trigger if we have selected objects and not in an input field
        if (selectedObjectIds.length > 0 && !isInputFocused()) {
          handleCopy()
        }
      }
      // CTRL+X or CMD+X (Mac): cut
      else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "x") {
        if (selectedObjectIds.length > 0 && !isInputFocused()) {
          handleCut()
        }
      }
      // CTRL+V or CMD+V (Mac): left to the browser, whose paste event
      // carries the system's clipboard - see the paste listener above.
      else if ((event.ctrlKey || event.metaKey) && event.key === "v") {
        // Nothing here.
      }
      // Check for CTRL+A or CMD+A (Mac)
      else if ((event.ctrlKey || event.metaKey) && event.key === "a") {
        // Only trigger if not in an input field
        if (!isInputFocused()) {
          event.preventDefault()
          handleSelectAll()
        }
      }
      // CTRL+G groups the selection; CTRL+U ungroups it, and so does
      // CTRL+SHIFT+G, which is what other drawing programs use
      // (lib/object-groups.ts). All three are the browser's too - "find
      // next", "view source", "find previous" - which a designer has no use
      // for, so their default is prevented.
      else if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key.toLowerCase() === "g" || event.key.toLowerCase() === "u")) {
        const ungroup = event.key.toLowerCase() === "u" ? !event.shiftKey : event.shiftKey
        const group = event.key.toLowerCase() === "g" && !event.shiftKey
        if ((ungroup || group) && !isInputFocused() && !isPreviewMode && !dialogOpen()) {
          event.preventDefault()
          if (ungroup) ungroupSelection()
          else groupSelection()
        }
      }
      // Escape leaves the group being edited. Here rather than on the
      // canvas: a group is entered from the object tree as well, and then
      // the canvas does not have the keyboard.
      else if (event.key === "Escape" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (!isInputFocused() && !isPreviewMode && !dialogOpen()) {
          // A tool waiting to be used is put down first - its hint says Esc
          // cancels (asked 2026-10-04).
          if (activeTool !== "select") setActiveTool("select")
          else leaveEditedGroup()
        }
      }
      // Enter goes into a table put together by snapping, one level down:
      // its first object, row by row (docs/2026-10-09-snap-tables.md).
      else if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        const target = event.target as HTMLElement | null
        const onControl = !!target?.closest?.("button, a, [role='button'], [role='menuitem']")
        if (!isInputFocused() && !onControl && !isPreviewMode && !dialogOpen() && selectedObjectIds.length === 1) {
          const table = findObjectById(currentScreen.objects, selectedObjectIds[0])
          const first = isSnapTable(table) ? firstInReadingOrder(table!.children ?? []) : undefined
          if (first) {
            event.preventDefault()
            setEditingContainerId(table!.id)
            setSelectedObjectIds([first.id])
          }
        }
      }
      // CTRL+Z undoes, CTRL+Y and CTRL+SHIFT+Z redo (docs/2026-09-23-undo.md).
      // Left to the browser inside an input, so a text field keeps its own
      // undo, and off in preview, where the project is read-only.
      else if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key.toLowerCase() === "z" || event.key.toLowerCase() === "y")) {
        if (!isInputFocused() && !isPreviewMode) {
          event.preventDefault()
          applyRestoredView(event.key.toLowerCase() === "y" || event.shiftKey ? history.redo() : history.undo())
        }
      }
    }

    // Helper function to check if an input field is focused
    const isInputFocused = () => {
      const activeElement = document.activeElement
      return (
        activeElement instanceof HTMLInputElement ||
        activeElement instanceof HTMLTextAreaElement ||
        activeElement instanceof HTMLSelectElement ||
        (activeElement as HTMLElement)?.isContentEditable
      )
    }

    // A dialog or a menu answers its own keys; the canvas behind it does not.
    const dialogOpen = () => !!document.querySelector('[role="dialog"], [role="menu"], [role="alertdialog"]')

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [selectedObjectIds, clipboard, handleCopy, handlePaste, handleSelectAll, isPreviewMode, applyRestoredView, history.undo, history.redo, projectOpen, demo, toast, handleSave, handleSaveAs, groupSelection, ungroupSelection, leaveEditedGroup, activeTool, currentScreen.objects, manageScreensOpen])

  // A button in the device's frame: the screen's panel, at that button's row
  // - so whatever was selected lets go.
  const handleHardwareButtonClick = useCallback((button: HardwareButton) => {
    setSelectedObjectIds([])
    setFocusedHardwareButton({ id: button.id, key: Date.now() })
  }, [])

  const handleSaveScreenButtonAction = useCallback(
    (buttonId: string, action: HardwareButtonAction | null) => {
      setProject((prev) => ({
        ...prev,
        screens: prev.screens.map((screen) =>
          screen.id === currentScreenId
            ? {
                ...screen,
                buttonActions: action
                  ? { ...screen.buttonActions, [buttonId]: action }
                  : (() => {
                      const newButtonActions = { ...screen.buttonActions }
                      delete newButtonActions[buttonId]
                      return newButtonActions
                    })(),
              }
            : screen,
        ),
      }))
    },
    [currentScreenId],
  )


  // The demo on a phone: its own page first (docs/2026-10-09-demo-instance.md,
  // decision 9).
  if (demo && phonePage) return <DemoPhoneStart onOpenAnyway={openAnyway} />

  if (openingInitial) {
    return (
      <div className="fixed inset-0 bg-background flex items-center justify-center text-sm text-muted-foreground">
        {initialToOpen ? <>Opening &quot;{initialToOpen}&quot;...</> : null}
      </div>
    )
  }

  // Every project must be tied to an available device. Until one is loaded
  // (settings.deviceId unset - on first load, with no project in the
  // address), block the editor entirely behind the start page.
  if (!project.settings.deviceId) {
    return (
      <>
        <StartupDeviceGate
          onNewProject={() => setNewProjectOpen(true)}
          onUploadProject={uploadProject}
          onRecoverProject={processUploadedProjectFile}
          error={deviceGateError}
          projects={
            <ProjectList
              openName={null}
              openUnsaved={false}
              openDraftKey={null}
              refreshKey={deviceGateError}
              onOpen={(name) => void openSavedProject(name)}
              onOpenDraft={(key) => void openUntitledDraft(key)}
              onRename={renameSavedProject}
              onDelete={deleteSavedProject}
            />
          }
        />
        <NewProjectDialog open={newProjectOpen} onOpenChange={setNewProjectOpen} onCreate={handleCreateProjectWithDevice} />
      </>
    )
  }

  return (
    <TopicAdderContext.Provider value={addTopic}>
    <DeviceTopicsContext.Provider value={project.settings.deviceTopics ?? NO_DEVICE_TOPICS}>
    <div className="h-screen w-full bg-background flex flex-col">
      <div className="fixed top-0 left-0 right-0 z-50 h-12 border-b border-border bg-card shadow-sm flex items-center px-4">
        <div className="flex items-center gap-1">
          <h1 className="text-lg font-semibold text-foreground pr-3">Schaltli</h1>
          {/* The name the project is saved under, with a dot while it has
              unsaved changes (docs/2026-09-23-explicit-save.md). */}
          <span
            data-testid="project-title"
            title={save.unsaved ? "Unsaved changes" : "Saved"}
            className="text-sm text-muted-foreground pr-3 max-w-64 truncate"
          >
            {save.unsaved && <span aria-label="Unsaved changes">• </span>}
            {save.displayName}
          </span>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-3 font-normal data-[state=open]:bg-accent data-[state=open]:text-accent-foreground"
              >
                File
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-48">
              <DropdownMenuItem onClick={() => void newProject()} className="flex items-center gap-2">
                <FilePlus2 className="w-4 h-4" />
                New Project
              </DropdownMenuItem>
              {/* The demo saves nothing (docs/2026-10-09-demo-instance.md,
                  decision 3): Save, Save As, Deploy and Version History stay
                  in the menu, so a visitor sees what the designer does, and
                  say why not here and how to get it (2026-10-10). */}
              <DropdownMenuItem
                onClick={() => (demo ? demoRefuses("save") : void handleSave())}
                className="flex items-center gap-2"
              >
                <Save className="w-4 h-4" />
                Save
                <DropdownMenuShortcut>Ctrl+S</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => (demo ? demoRefuses("save") : handleSaveAs())}
                className="flex items-center gap-2"
              >
                <SaveAll className="w-4 h-4" />
                Save As...
                <DropdownMenuShortcut>Ctrl+Shift+S</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => (demo ? demoRefuses("save") : setSaveTemplateOpen(true))}
                className="flex items-center gap-2"
              >
                <LayoutTemplate className="w-4 h-4" />
                Save as Template...
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <ExportDialog project={project}>
                <DropdownMenuItem onSelect={(e) => e.preventDefault()} className="flex items-center gap-2">
                  <PackageCheck className="w-4 h-4" />
                  Export Project
                </DropdownMenuItem>
              </ExportDialog>
              {/* Live device deploy - env-gated off on the public demo
                  instance: a public, unauthenticated deploy button could
                  only ever target this app's own operator's devices
                  (devices announce themselves only on the broker this
                  instance's own backend is wired to), which is neither
                  useful to a visitor nor free of real wear (a full
                  e-paper refresh) on real hardware.

                  Android was excluded here until 2026-09-21 - "no
                  self-update firmware path exists there yet" - which stopped
                  being true when the app learned to announce itself and to
                  take a deploy (docs/2026-09-21-android-self-announce.md). */}
              {demo && (
                <DropdownMenuItem
                  onClick={() => demoRefuses("deploy")}
                  className="flex items-center gap-2"
                >
                  <Rocket className="w-4 h-4" />
                  Deploy to Device
                </DropdownMenuItem>
              )}
              {process.env.NEXT_PUBLIC_DEPLOY_ENABLED === "true" && !demo && (
                // Deploy only binds the project to the device it went to -
                // a fact, not an edit, so it is no undo step and survives
                // every undo (carryDeviceBinding, docs/2026-09-23-undo.md).
                <DeployDialog project={project} onProjectUpdate={history.amend} onProjectChange={setProject} onSaveBeforeDeploy={saveBeforeDeploy}>
                  <DropdownMenuItem onSelect={(e) => e.preventDefault()} className="flex items-center gap-2">
                    <Rocket className="w-4 h-4" />
                    Deploy to Device
                  </DropdownMenuItem>
                </DeployDialog>
              )}
              {/* Asks about unsaved changes first. The file picker still
                  opens: the click on the question's button is a fresh user
                  gesture, which is what a picker needs. */}
              <DropdownMenuItem
                onClick={async () => {
                  if (await confirmLeave()) void uploadProject()
                }}
                className="flex items-center gap-2"
              >
                <Upload className="w-4 h-4" />
                Upload Project
              </DropdownMenuItem>
              <DropdownMenuItem onClick={downloadProject} className="flex items-center gap-2">
                <Download className="w-4 h-4" />
                Download Project
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {demo && (
                <DropdownMenuItem
                  onClick={() => demoRefuses("versions")}
                  className="flex items-center gap-2"
                >
                  <History className="w-4 h-4" />
                  Version History
                </DropdownMenuItem>
              )}
              {!demo && (
                <VersionHistoryDialog projectName={save.savedName} onRestoreVersion={restoreVersion}>
                  <DropdownMenuItem onSelect={(e) => e.preventDefault()} className="flex items-center gap-2">
                    <History className="w-4 h-4" />
                    Version History
                  </DropdownMenuItem>
                </VersionHistoryDialog>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <SaveProjectDialog
            open={saveDialog !== null}
            onOpenChange={(open) => {
              if (open) return
              setSaveDialog(null)
              finishSaveDialog(null)
            }}
            title={saveDialog === "saveAs" ? "Save Project As" : "Save Project"}
            suggestedName={save.savedName ?? project.name}
            onSave={async (target) => {
              const saved =
                target.kind === "new" ? await save.saveAsNew(target.name) : await save.saveInto(target.name)
              finishSaveDialog(saved)
            }}
          />
          <NewProjectDialog open={newProjectOpen} onOpenChange={setNewProjectOpen} onCreate={handleCreateProjectWithDevice} />
          <SaveTemplateDialog
            open={saveTemplateOpen}
            onOpenChange={setSaveTemplateOpen}
            project={project as unknown as Parameters<typeof SaveTemplateDialog>[0]["project"]}
            onSaved={(name) => toast({ title: "Template saved", description: `New Project offers "${name}" for this device.` })}
          />
          <LeaveProjectDialog
            open={leavePromptOpen}
            projectName={save.displayName}
            onChoice={(choice) => {
              leaveChoiceRef.current?.(choice)
              leaveChoiceRef.current = null
            }}
          />

          <ProjectSettingsDialog
            project={project}
            currentScreenId={currentScreenId}
            onProjectUpdate={setProject}
            projectSettingsTab={projectSettingsTab}
            showProjectSettings={showProjectSettings}
            setShowProjectSettings={setShowProjectSettings}
            setShowMqttDiscovery={setShowMqttDiscovery}
            onDeviceResolved={() => setDeviceStaleWarning(null)}
          />

          {/* Undo and redo sit up here rather than in the tools ribbon,
              which can be hidden - these should always be at hand. Off in
              preview, like the keys (docs/2026-09-23-undo.md). */}
          <TooltipProvider>
            <div className="flex items-center ml-2 pl-2 border-l border-border">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 w-8 p-0"
                    aria-label="Undo"
                    disabled={!history.canUndo || isPreviewMode}
                    onClick={handleUndo}
                  >
                    <Undo2 className="w-4 h-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Undo ({shortcutPrefix}Z)</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 w-8 p-0"
                    aria-label="Redo"
                    disabled={!history.canRedo || isPreviewMode}
                    onClick={handleRedo}
                  >
                    <Redo2 className="w-4 h-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Redo ({shortcutPrefix}Y)</TooltipContent>
              </Tooltip>
            </div>
          </TooltipProvider>
        </div>

        {/* The demo's notice (docs/2026-10-09-demo-instance.md, decision 3):
            nothing is saved, and how to keep what was built. */}
        {demo && (
          <div data-testid="demo-notice" className="ml-auto pl-4 text-xs text-muted-foreground truncate">
            Demo - nothing is saved. Download Project takes your screen with you.{" "}
            <a href={DEMO_INSTALL_URL} target="_blank" rel="noreferrer" className="underline">
              Install Schaltli
            </a>
            {" · "}
            <a href={DEMO_COUNTING_URL} target="_blank" rel="noreferrer" className="underline">
              Visits counted anonymously, no cookies
            </a>
          </div>
        )}

        {/* «Listen to Broker» (docs/2026-10-14-topic-discovery.md, decision
            7): a window for looking at the broker, its dot green while the
            designer listens. */}
        <Button
          variant="ghost"
          size="sm"
          className={cn("h-8 px-3 gap-1.5 font-normal", !demo && "ml-auto")}
          onClick={() => setShowMqttDiscovery(true)}
          data-testid="listen-to-broker"
        >
          <span
            aria-hidden
            className={cn(
              "h-2 w-2 rounded-full",
              listenState === "listening" ? "bg-green-600" : listenState === "connecting" ? "bg-amber-500" : "bg-muted-foreground/40",
            )}
          />
          Listen to Broker
        </Button>

        <Button variant="ghost" size="sm" className="h-8 px-3 gap-1.5 font-normal" asChild>
          <a href={HANDBOOK_URL} target="_blank" rel="noreferrer" data-testid="help-link">
            <CircleHelp className="w-4 h-4" />
            Help
          </a>
        </Button>

        {/* Preview and designer: the red switch under the device
            (DemoModeSwitch), in the demo and here alike since 2026-10-11 -
            the toolbar's «Preview» / «Exit Preview» button said where you
            were only while it was pressed. */}
      </div>

      <div className="mt-12 mb-8 flex-1 flex flex-col min-h-0">
        {deviceStaleWarning && (
          <div className="shrink-0 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <p className="text-sm text-amber-800 dark:text-amber-400">{deviceStaleWarning}</p>
          </div>
        )}
        {deviceUpgrade && !isPreviewMode && (
          <div
            data-testid="device-upgrade-bar"
            className="shrink-0 border-b border-primary/30 bg-primary/10 px-4 py-2 flex items-center gap-3"
          >
            <Sparkles className="w-4 h-4 text-primary shrink-0" />
            <p className="text-sm flex-1">
              {`"${deviceUpgrade.deviceName}" can do more than this project knows. `}
              {deviceUpgrade.newTypes.length > 0
                ? `New: ${deviceUpgrade.newTypes.map(objectTypeLabel).join(", ")}.`
                : deviceUpgrade.newFeatures.length > 0
                  ? "New functions for the objects you have."
                  : (deviceUpgrade.newTopics ?? []).some((topic) => suppliesBattery([{ topic, type: "text" }]))
                    ? `New: ${DISPLAY_BATTERY}, off until you switch it on in Settings › Topics.`
                    : `New: ${(deviceUpgrade.newTopics ?? []).join(", ")}.`}
            </p>
            <Button size="sm" onClick={() => void applyDeviceUpgrade(deviceUpgrade)} disabled={deviceUpgrading}>
              Update device
            </Button>
          </div>
        )}


      <div className="flex-1 flex min-h-0">
        {/* The demo has one project and saves none: no list - «Your van» in
            its place, in the preview too, where it shows best
            (docs/2026-10-09-demo-instance.md, decision 8). */}
        {demo && <DemoScenePanel wide={isPreviewMode} />}
        {/* «Manage Screens» takes the room of the screens list, which it
            shows better, as PowerPoint's slide sorter hides the slides beside
            it; the projects stay, and opening one shows its screens there
            (decided by the user 2026-10-18). */}
        {!isPreviewMode && !demo && (
          <ProjectsPanel
            openName={save.savedName}
            openUnsaved={save.unsaved}
            openDraftKey={save.savedName === null ? untitledDraftKey : null}
            refreshKey={save.savedVersionId}
            onOpen={(name) => void openSavedProject(name)}
            onOpenDraft={(key) => void openUntitledDraft(key)}
            onRename={renameSavedProject}
            onDelete={deleteSavedProject}
            onNewProject={() => void newProject()}
          />
        )}
        {/* In the demo's preview no screens list: the device's navigator
            moves between them, and the editor's furniture gone is what tells
            the preview from the designer (2026-10-10). */}
        {!(demo && isPreviewMode) && !(manageScreensOpen && !isPreviewMode) && (
        <ScreensPanel
          project={project}
          variant={shownVariant}
          currentScreenId={isPreviewMode ? (previewScreenId ?? currentScreenId) : currentScreenId}
          onScreenChange={isPreviewMode ? setPreviewScreenId : setCurrentScreenId}
          onProjectUpdate={setProject}
          onCopyScreen={handleCopyScreen}
          onManageScreens={() => setManageScreensOpen(true)}
          previewMode={isPreviewMode}
          onAddAsset={addAsset}
          onIncrementNextId={() => setProject((prev) => ({ ...prev, nextId: prev.nextId + 1 }))}
        />
        )}
        {/* The palette (docs/2026-11-06-palette.md): docked, its column here;
            minimized, its rail; floating, over the canvas from here. */}
        {!isPreviewMode && (
          <Palette
            request={paletteRequest}
            disabled={manageScreensOpen}
            parts={(list) => (
              <PartRows
                list={list}
                activeTool={activeTool}
                onPress={pressTool}
                onChange={setActiveTool}
                supportedObjectTypes={project.settings.supportedObjectTypes}
                navigatorPlaceable={!!currentScreen?.isMaster && !currentScreen.objects.some((o) => o.type === "navigator")}
              />
            )}
            prebuilt={(list) => (
              <PrebuiltRows
                list={list}
                onSelect={pressPrebuilt}
                onGiveUp={giveUpPrebuilt}
                armedEntryId={activeTool === "baustein" ? armedBlock?.entry.id : undefined}
                supportedObjectTypes={project.settings.supportedObjectTypes}
                own={batteryOn(project.topics) ? OWN_PREBUILTS : undefined}
              />
            )}
          />
        )}

        {manageScreensOpen && !isPreviewMode ? (
          <ManageScreens
            project={project}
            variant={shownVariant}
            currentScreenId={currentScreenId}
            onProjectUpdate={setProject}
            onScreenChange={setCurrentScreenId}
            onOpenScreen={(screenId) => {
              setCurrentScreenId(screenId)
              setManageScreensOpen(false)
            }}
            onOpenScreenIconSelector={handleScreenIconSelect}
            onClose={() => setManageScreensOpen(false)}
          />
        ) : (
        <>
        <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex-1 min-h-0 relative flex items-center justify-center overflow-auto">
          <Canvas
            backdrop={demo && isPreviewMode ? "felt" : "plain"}
            onDeviceBottom={onDeviceBottom}
            projectScreens={project.screens}
            screen={displayedScreen}
            popupUnderlay={popupUnderlay}
            onClosePopup={() => setPreviewPopupId(null)}
            masterObjects={masterObjects}
            masterScreen={displayedScreenMaster}
            selectedObjectIds={selectedObjectIds}
            onSelectObject={onSelectObject}
            onSelectObjects={onSelectObjects}
            onUpdateObject={updateObject}
            onDeleteObject={deleteObject}
            snapGuides={currentSnapGuides}
            zoom={canvasZoom}
            offset={canvasOffset}
            onZoomChange={setCanvasZoom}
            onOffsetChange={setCanvasOffset}
            activeTool={activeTool}
            onAddObject={addObject}
            onMoveObject={moveObject}
            onSnapDrop={snapDrop}
            onSnapMoveOut={snapMoveOut}
            treeCarry={treeCarry}
            onCarryTo={carryTo}
            onMoveIntoArea={moveIntoAreaOf}
            onBlockCarry={armedBlockCarry}
            ribbonPress={ribbonPress}
            onRibbonCarry={ribbonCarryBegun}
            onPlaceBlockTable={placeBlockTable}
            onToolChange={setActiveTool}
            selectedIconAssetId={project.settings.selectedIconAssetId}
            onIconToolClick={handleCanvasIconClick}
            projectAssets={project.assets}
            topics={isPreviewMode ? previewTopics : project.topics}
            combinedTopics={project.combinedTopics}
            fonts={project.fonts} // Added fonts prop to Canvas
            textScale={screenTextScale(project, currentScreen)}
            hardwareButtons={project.hardwareButtons} // Added hardware buttons prop
            onHardwareButtonClick={handleHardwareButtonClick} // Added hardware button click handler
            onManageTopics={handleManageTopics}
            onMqttDiscovery={handleMqttDiscovery}
            onCopy={handleCopy}
            onCut={handleCut}
            onPaste={() => handlePaste()}
            onPasteBeside={handlePasteBeside}
            canPasteBeside={editMenu.canPasteBeside}
            onPasteReplace={handlePasteReplace}
            canPasteReplace={editMenu.canPasteReplace}
            onSelectAll={handleSelectAll}
            hasClipboard={clipboard.length > 0}
            screenWidth={project.screenWidth}
            screenHeight={project.screenHeight}
            projectName={project.name}
            numberSeparators={projectSeparators(project.settings)}
            dateLanguage={project.settings.dateLanguage}
            deviceModel={project.settings.deviceName}
            deviceId={project.settings.boundInstanceId}
            adornment={project.adornment}
            showAdornment={showAdornment}
            adornmentDrawingArea={project.adornmentDrawingArea}
            adornmentRotation={project.settings.rotation ?? 0}
            screenShape={project.settings.screenShape}
            deviceAnimates={project.settings.screenMotion !== false}
            popupCloseRadius={project.settings.popupCloseRadius}
            supportedObjectTypes={project.settings.supportedObjectTypes}
            colorDepth={project.settings.colorDepth}
            theme={themeFor(displayedScreen, project.screens)}
            variant={shownVariant}
            editingContainerId={editingContainerId}
            onSetEditingContainer={setEditingContainerId}
            onAddPanel={addPanelToTabControl}
            onGroup={groupSelection}
            onUngroup={ungroupSelection}
            canGroup={canGroupSelection}
            canUngroup={canUngroupSelection}
            convertible={selectedObjects.length === 1 ? selectedObjects[0] : null}
            onConvertObject={convertObjectTo}
            previewMode={isPreviewMode}
            onPreviewButtonAction={handlePreviewButtonAction}
            chartView={isPreviewMode ? (rangeViews[displayedScreen.id] ?? openView(displayedScreen.timeRange)) : undefined}
            onChartView={(view) => setRangeViews((prev) => ({ ...prev, [displayedScreen.id]: view }))}
            swipeNeighbourCanvas={swipeNeighbourCanvas}
            onPreviewPublish={handlePreviewPublish}
            onPreviewAsk={handlePreviewAsk}
            onPreviewSetLevel={handlePreviewSetLevel}
            liveValues={isPreviewMode && previewSource === "live" ? liveValuesWithTheme : null}
            askedValues={isPreviewMode ? shownAskedValues : null}
          />
          {isPreviewMode && !previewPopup && (
            <SwipeNeighbours ref={swipeNeighboursRef} project={project} screenId={previewScreen.id} variant={shownVariant} />
          )}
          {demoSwitchAt !== null && (
            <DemoModeSwitch preview={isPreviewMode} onPreview={enterPreviewMode} onDesigner={exitPreviewMode} floatAt={demoSwitchAt} felt={!!demo} />
          )}
        </div>
        {demoSwitchAt === null && (
          <DemoModeSwitch preview={isPreviewMode} onPreview={enterPreviewMode} onDesigner={exitPreviewMode} floatAt={null} felt={!!demo} />
        )}
        </div>

        {/* The demo's preview has no panel on the right: «Your van» takes
            its room (2026-10-10). */}
        {!(demo && isPreviewMode) && (
          <>
        {/* Drag handle for the right panel - widened to a comfortable 4px
            hit target (the visible border stays 1px) since a 1px-wide
            drag target is nearly unhittable with a mouse. */}
        <div
          className="w-1 shrink-0 cursor-col-resize hover:bg-primary/30 active:bg-primary/50"
          onMouseDown={() => setIsResizingRightPanel(true)}
        />

        <div className="shrink-0 border-l border-border bg-card flex flex-col min-h-0" style={{ width: rightPanelWidth }}>
          {isPreviewMode ? (
            <>
              <div className="shrink-0 px-3 py-2 text-xs font-medium text-muted-foreground border-b border-border flex items-center justify-between gap-2">
                <span>MQTT Topic Values</span>
                <div className="flex shrink-0 rounded-md border border-border overflow-hidden" role="group" aria-label="Preview values">
                  {(["live", "simulation"] as const).map((source) => (
                    <button
                      key={source}
                      type="button"
                      aria-pressed={previewSource === source}
                      onClick={() => choosePreviewSource(source)}
                      className={cn(
                        "px-2 py-0.5 text-xs",
                        previewSource === source ? "bg-primary text-primary-foreground" : "hover:bg-accent",
                      )}
                    >
                      {source === "live" ? "Live" : "Simulation"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto">
                <TopicValuesPanel
                  topics={project.topics}
                  previewTopicValues={previewTopicValues}
                  localValues={localValues}
                  onSetTopicValue={handleSetPreviewTopicValue}
                  source={previewSource}
                  liveStatus={liveStatus}
                  liveValues={liveValues}
                  brokerUrl={previewMqtt.config.websocketUrl}
                  brokerError={previewMqtt.error}
                />
              </div>
            </>
          ) : (
            <>
              <div className="shrink-0 basis-64 border-b border-border flex flex-col min-h-0">
                <div className="shrink-0 px-3 py-2 text-xs font-medium text-muted-foreground border-b border-border">
                  Objects
                </div>
                <ObjectTreePanel
                  screen={currentScreen}
                  objects={currentScreen.objects}
                  selectedObjectIds={selectedObjectIds}
                  onSelectObject={onSelectObject}
                  onMoveObject={moveObject}
                  onCarry={setTreeCarry}
                  onCarryTo={carryTo}
                  onSetEditingContainer={setEditingContainerId}
                  onToggleLocked={(id, locked) => updateObject(id, { locked: locked || undefined })}
                  editMenu={editMenu}
                />
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto">
                {/* The role pickers show each role in the current screen's theme,
                    in the variant the canvas shows (theme-context.tsx). */}
                <ThemeViewContext.Provider
                  value={{
                    theme: themeFor(currentScreen, project.screens),
                    variant: themeVariant,
                  }}
                >
                  <PropertyPanel
                    selectedObject={selectedObject}
                    selectedObjects={selectedObjects}
                    onUpdateObject={updateObject}
                    onMakeCellArea={makeCellArea}
                    onDeclareTopics={declareTopics}
                    onUpdateObjects={updateObjects}
                    currentScreen={currentScreen}
                    onUpdateScreenColors={updateScreenColors}
                    onRenameScreen={renameCurrentScreen}
                    onSetScreenMaster={setCurrentScreenMaster}
                    onSetScreenShowMaster={setCurrentScreenShowMaster}
                    onPatchScreen={patchCurrentScreen}
                    onAddHistoryBelow={historyBelowOf(project, currentScreenId).length > 0 ? addHistoryBelow : undefined}
                    screenWidth={project.screenWidth}
                    screenHeight={project.screenHeight}
                    onSetScreenType={setCurrentScreenType}
                    onClearScreenIcon={clearCurrentScreenIcon}
                    onSetScreenTheme={setCurrentScreenTheme}
                    onSetScreenTypography={setCurrentScreenTypography}
                    typographies={project.settings.typographies}
                    projectAssets={project.assets}
                    onAddAsset={addAsset}
                    topics={project.topics}
                    combinedTopics={project.combinedTopics ?? []}
                    numberSeparators={projectSeparators(project.settings)}
                    fonts={project.fonts} // Added fonts prop
                    textScale={screenTextScale(project, currentScreen)}
                    colorDepth={project.settings.colorDepth || "24bit"} // Added color depth
                    deviceAnimates={project.settings.screenMotion !== false}
                    setProjectSettingsTab={setProjectSettingsTab}
                    setShowProjectSettings={setShowProjectSettings}
                    onOpenIconPropertiesSelector={handleIconPropertiesIconSelect}
                    focusedHardwareButton={focusedHardwareButton}
                    justCreatedId={justCreatedId}
                    onJustCreatedFocused={() => setJustCreatedId(null)}
                    allScreens={project.screens}
                    onSaveScreenButtonAction={handleSaveScreenButtonAction}
                    supportsSoftwareButtons={project.settings.supportsSoftwareButtons || false}
                    deviceActions={project.settings.deviceActions || []}
                    hardwareButtons={project.hardwareButtons ?? []}
                    nextId={project.nextId}
                    onIncrementNextId={incrementNextId}
                    setIconSelectorContext={setIconSelectorContext}
                    setShowIconSelector={setShowIconSelector}
                    onSelectObject={onSelectObject}
                    editingTabContext={editingTabContext}
                    onSetEditingTabContext={(context) => setEditingContainerId(context?.panelId ?? null)}
                    onAddPanel={addPanelToTabControl}
                    onGroup={groupSelection}
                    canGroup={canGroupSelection}
                    onConvertObject={convertObjectTo}
                    supportedObjectTypes={project.settings.supportedObjectTypes}
                    onUngroup={ungroupSelection}
                  />
                </ThemeViewContext.Provider>
              </div>
            </>
          )}
        </div>
          </>
        )}
        </>
        )}
      </div>
      </div>

      <BrokerListener />
      <div className="fixed bottom-0 left-0 right-0 z-50 h-8 border-t border-border bg-card flex items-center justify-end px-4">
        <div className="flex items-center gap-4">
          {/* The designer listening to its broker in the background
              (docs/2026-10-14-topic-discovery.md, decision 1); off with one
              click, kept per browser. */}
          <FooterSwitch
            label="Listening"
            checked={listening}
            onChange={setListening}
            title="Listen to the broker in the background, for the topic pickers and «Listen to Broker»"
          />
          <span className="text-xs text-muted-foreground">
            {project.screenWidth} × {project.screenHeight}
          </span>
          {/* Which variant of the themes the canvas, the thumbnails and the
              preview show. View state: not saved, not an undo step. A grey or
              1-bit device has one variant, so there is nothing to switch
              (docs/2026-09-24-themes-model.md, criterion 4). In the preview,
              once the installation says light or dark on THEME_STATE_TOPIC,
              that decides (shownVariant): the switch shows it and is out of
              reach, where it used to look dead (2026-11-12). */}
          <FooterSwitch
            label="Dark"
            checked={(project.settings.colorDepth || "24bit") === "24bit" && (themeFromTopic ? shownVariant : themeVariant) === "dark"}
            onChange={(dark) => setThemeVariant(dark ? "dark" : "light")}
            disabled={(project.settings.colorDepth || "24bit") !== "24bit" || themeFromTopic}
            title={
              (project.settings.colorDepth || "24bit") !== "24bit"
                ? "This device shows one variant only"
                : themeFromTopic
                  ? `Follows the installation: ${THEME_STATE_TOPIC} says ${shownVariant}`
                  : "Show the dark variant of the themes"
            }
          />
          <FooterSwitch
            label="Adornment"
            checked={showAdornment}
            onChange={(checked) => {
              setShowAdornment(checked)
              window.localStorage.setItem("schaltli.showAdornment", String(checked))
            }}
          />
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-8">{Math.round(canvasZoom * 100)}%</span>
            <div className="w-20">
              <Slider
                value={[getCurrentZoomIndex()]}
                onValueChange={([value]) => handleZoomChange(value)}
                min={0}
                max={zoomLevels.length - 1}
                step={1}
                className="w-full"
              />
            </div>
          </div>
        </div>
      </div>

      <IconSelectorModal
        isOpen={showIconSelector}
        onClose={() => {
          setShowIconSelector(false)
          setIconClickPosition(null)
          setIconSelectorContext(null)
        }}
        onSelectIcon={handleIconSelect}
        existingAssets={project.assets}
        onAddAsset={addAsset}
        nextId={project.nextId}
        onIncrementNextId={() => setProject((prev) => ({ ...prev, nextId: prev.nextId + 1 }))}
      />

      <ListenViewer
        isOpen={showMqttDiscovery}
        onClose={() => setShowMqttDiscovery(false)}
        projectTopics={project.topics}
        onUseAsExamples={(topic, examples) =>
          setProject((prev) => ({ ...prev, topics: prev.topics.map((t) => (t.topic === topic ? { ...t, examples } : t)) }))
        }
      />
    </div>
    </DeviceTopicsContext.Provider>
    </TopicAdderContext.Provider>
  )
}
