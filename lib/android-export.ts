import JSZip from "jszip"
import { withExportedGuard } from "@/lib/guard"
import { exportedSettingsPin } from "@/lib/device-settings"
import { exportedInstrumentPng, instrumentFeature, isStyledInstrument } from "@/lib/instrument-export"
import { exportedClockPng, exportedDateNames, projectHasClock } from "@/lib/clock-export"
import { whenInstrumentFontsReady } from "@/lib/instrument-fonts"
import { assertCombinedExportable } from "./combined-topics"
import { AssetExporter } from "./asset-export"
import { decodeSVGContent, tintedIconDataUrl, iconCacheKey } from "./svg-utils"
import { mergeMasterAndScreenObjects } from "./object-order"
import { applyTheme, applyThemeWithDark, assertDeviceColours, darkVariantOf, resolveColor, themeFor } from "./themes"
import { mapObjectsDeep } from "./object-tree"
import { resolveMasterScreen, resolveBackgroundColor } from "./master-screen"
import { exportedButtonAction } from "./hardware-button-actions"
import { projectSeparators } from "./placeholders"
import { exportedTextProperties, liveIconValue, withLiveIconFallbacks } from "./object-text"
import { evaluationOrder } from "./combined-topics"
import { exportedTopics } from "./render-screen"
import type { Project } from "@/components/project-editor"
import { isLevelType, isSwitchType, withoutLevelHeader } from "@/lib/object-types"
import { rasterisedIconOnBaseline } from "@/lib/svg-utils"
import { dissolveGroupsInProject } from "@/lib/object-groups"
import { exportedEnergyDiagram, iconLookColour } from "@/lib/energy-diagram-object"
import { normalizeChart } from "@/lib/chart"
import type { EnergyNode } from "@/lib/energy-diagram"
import { withPopupsApart, withoutDeadPopupActions } from "@/lib/popup"
import { backArrowEdges, backEntryKey, backEntryScreen, darkProperties, exportBackBar, entryKey, entryLook, entrySize, exportBar, navigatorEntryObjects, navigatorsOf, themeSwitchAt, themeSwitchKey, themeSwitchObjects, withBackArrowAssets, withDarkColours, withThemeSwitchAssets } from "@/lib/navigator-entries"
import { navigatorScreens } from "@/lib/navigator"
import { backOf, isInGraph, mainRow, neighboursOf } from "@/lib/screen-graph"
import { pullTabColor } from "@/lib/pull-tabs"
import {
  buttonIconKey,
  buttonIconUrl,
  colouredIcon,
  drawSoftwareButton,
} from "@/components/canvas/renderers/render-software-button"
import {
  switchFontMetrics,
  switchForm,
  switchKnob,
  switchKnobIcon,
  switchKnobLook,
  switchLook,
} from "@/lib/switch-shape"
import { buttonFaces, buttonRadiusPxOf } from "@/lib/button-shape"
import { renderToggleButton } from "@/components/canvas/renderers/render-toggle-button"

// Exports a project targeting an "android" platform DDF (see
// lib/device-description.ts's DeviceDescriptionFile.device.platform) as a
// generic JSON + PNG bundle, instead of the firmware-specific BMP/PBM +
// project.json AssetExporter/ExportDialog produce. There's no firmware repo
// consuming this - Android needs no bitmap quantization (colorDepth is
// always effectively 24bit) and no device-specific upload protocol, so this
// intentionally does not reuse ExportDialog's project.json shape verbatim;
// it's close (same screens/objects structure) but points at .png assets and
// real .ttf font files instead of .bmp/.pbm and embedded BDF text.
//
// What it does share with lib/project-zip.ts is every place the *designer*
// resolves something so the consumer never has to know the mechanism exists:
// master-screen inheritance and hardware-button (and therefore swipe)
// actions are flattened away here, and {project:name} is written in. Every
// other text placeholder ({topic:…}, {device:…}) goes to the app as written,
// for it to resolve live (docs/2026-09-25-text-placeholders.md).

/** Filenames come from an icon's cache key, which carries a "#rrggbb" tint. */
function iconFilenameFor(cacheKey: string): string {
  return `icons/${cacheKey.replace(/[^a-zA-Z0-9_-]/g, "-")}.svg`
}

export async function exportAndroidProject(authoredProject: Project): Promise<Blob> {
  // A circular reference among combined topics is refused, naming it
  // (lib/combined-topics.ts).
  assertCombinedExportable(authoredProject)
  // The app has never heard of a group either (lib/object-groups.ts): its
  // children arrive as the objects they are, where they are on the screen.
  // A button opening a popup that is not there does nothing (lib/popup.ts).
  // A live icon keeps its live value (lib/object-text.ts withLiveIconFallbacks);
  // the app draws it from 1.4 on, as it draws no static icon of its own.
  // The navigator's light/dark switch draws icons of its own (lib/navigator-entries.ts).
  const project = withBackArrowAssets(withThemeSwitchAssets(withoutDeadPopupActions(dissolveGroupsInProject(withLiveIconFallbacks(authoredProject)))))
  const zip = new JSZip()
  const assets = zip.folder("assets")
  if (!assets) throw new Error("Failed to create assets folder")

  const exporter = new AssetExporter({
    colorDepth: "24bit",
    screenWidth: project.screenWidth,
    screenHeight: project.screenHeight,
  })

  // Master screens never appear as their own screen - each screen that
  // references one via masterScreenId gets that master's objects, background
  // and button actions merged into it instead, exactly as lib/project-zip.ts
  // does for a firmware. Until this existed, a project that put its shared
  // artwork on a master exported to Android as a set of empty screens, and
  // there was nothing in the bundle to say why.
  const realScreens = project.screens.filter((screen) => !screen.isMaster)
  const resolvedScreens = realScreens.map((screen) => {
    const masterScreen = resolveMasterScreen(screen, project.screens)
    // Roles resolved against this screen's theme, light, at full colour
    // (lib/themes.ts): the app draws hex, never roles.
    const theme = themeFor(screen, project.screens)
    const merged = mergeMasterAndScreenObjects(masterScreen?.objects ?? [], screen.objects, screen)
    const objects = applyTheme(merged, theme, "light", "24bit")
    // What the app's JSON carries: the light colours, and beside each that
    // comes from a role its dark value as <key>Dark (docs/2026-09-25-
    // themes-export.md). The bakes below work from `objects`.
    const jsonObjects = applyThemeWithDark(merged, theme, "24bit")
    // The same objects in the dark variant, for the dark bakes.
    const darkObjects = applyTheme(merged, theme, "dark", "24bit")
    // What leaves for the app is a hex or "transparent", never a role.
    assertDeviceColours(jsonObjects, `screen ${screen.name ?? screen.id}`)
    const background = resolveBackgroundColor(screen, masterScreen).color
    return {
      screen,
      masterScreen,
      objects,
      darkObjects,
      jsonObjects,
      backgroundColor: resolveColor(background, theme, "light", "24bit"),
      backgroundColorDark: resolveColor(background, theme, "dark", "24bit"),
    }
  })

  // Writes a bake under assets/ and returns its path. A dark bake gets
  // "-dark" before the extension - unless its bytes equal the light bake of
  // the same name, which it then simply names (one file, both fields).
  //
  // An object whose id already ends in "-dark" could own a dark twin's name
  // for its light picture; the export stops rather than let one replace the
  // other.
  const writtenBytes = new Map<string, Uint8Array>() // light bakes, by filename
  const writtenDark = new Set<string>()
  const writeBake = async (filename: string, bytes: Uint8Array, dark: boolean): Promise<string> => {
    if (dark) {
      const lightBytes = writtenBytes.get(filename)
      if (lightBytes && lightBytes.length === bytes.length && lightBytes.every((b, i) => b === bytes[i])) {
        return `assets/${filename}`
      }
      if (!/\.[^./]+$/.test(filename)) throw new Error(`A bake without an extension cannot get a dark twin: ${filename}`)
      filename = filename.replace(/(\.[^./]+)$/, "-dark$1")
    }
    if (dark ? writtenBytes.has(filename) : writtenDark.has(filename)) {
      throw new Error(
        `Export: the picture ${filename} is both a dark picture and another object's light one. ` +
          `Rename the object whose id ends in "-dark".`,
      )
    }
    assets.file(filename, bytes)
    if (dark) writtenDark.add(filename)
    else writtenBytes.set(filename, bytes)
    return `assets/${filename}`
  }

  // No background picture per screen since 2026-10-13
  // (tasks/android-draws-all-plan.md): the app fills the screen colour and
  // draws box, line and fixed icon itself, as every board has since
  // 2026-09-25 (device contract §2, «Static content»). The picture never held
  // what a switcher's panel shows, so a box there was missing on the phone,
  // and a screen's background image now reaches no device at all.

  // Icon assets as their original SVGs, not pre-flattened bitmaps - unlike
  // e-paper firmware, a real Android renderer can composite/recolor vector
  // icons itself (needed for e.g. MQTTIconField picking one of several icons
  // live at runtime, which is never baked into a flattened background).
  //
  // Written per *usage* rather than per asset, because an icon's colour
  // belongs to the object that placed it: the same bulb asset can be one
  // Switch's white icon and another's orange one. Tinting happens here,
  // through the designer's own tintedIconDataUrl - the alternative was a
  // second implementation of applyIconColor's rules (is this SVG tintable,
  // repaint or set a root fill, flatten or not) inside the Android app,
  // which is exactly the kind of second copy that drifts.
  const iconFiles = new Map<string, string>() // cache key -> asset path
  const iconPathFor = (
    assetId: string | undefined,
    color?: string | null,
    flatten?: boolean,
  ): string | undefined => {
    if (!assetId) return undefined
    const asset = project.assets.find((a) => a.id === assetId && a.type === "icon")
    if (!asset?.data) return undefined
    const key = iconCacheKey(asset.id, color, flatten)
    let assetPath = iconFiles.get(key)
    if (!assetPath) {
      const filename = iconFilenameFor(key)
      assets.file(filename, decodeSVGContent(tintedIconDataUrl(asset.data, color, flatten)))
      assetPath = `assets/${filename}`
      iconFiles.set(key, assetPath)
    }
    return assetPath
  }

  // TTF fonts as real .ttf files (an Android app needs an actual font file
  // to bundle/load, not an inline data: URL) - BDF-format fonts have no
  // browser-registered equivalent and aren't expected on an android-
  // platform device, so they're referenced by id only, without a file.
  // Deduped by internal/family name: a DDF commonly declares several sized
  // "Roboto 12px"/"Roboto 16px"/etc. entries that all point at the exact
  // same underlying .ttf (the size is just declared metadata, same as BDF
  // fonts already work) - writing each one out separately would bloat the
  // bundle with identical multi-hundred-KB copies for no reason.
  const writtenFontFiles = new Map<string, string>() // internalName/name -> asset path
  const fontEntries = project.fonts.map((font) => {
    if (font.format !== "ttf" || !font.data?.startsWith("data:")) {
      // No file to ship, but its vertical measure still travels: a level
      // indicator's header is laid out from ascent/descent, and an entry
      // without them would be laid out from four fifths of the size instead
      // (LevelShape.kt's fontMetricsOf) - a header one row off, on a
      // platform where nothing else would explain it.
      return {
        id: font.id,
        displayName: font.displayName,
        size: font.size,
        ascent: font.ascent,
        descent: font.descent,
      }
    }
    const familyKey = font.internalName ?? font.name
    let assetPath = writtenFontFiles.get(familyKey)
    if (!assetPath) {
      const base64 = font.data.split(",")[1] ?? ""
      const filename = `fonts/${familyKey}.ttf`
      assets.file(filename, base64, { base64: true })
      assetPath = `assets/${filename}`
      writtenFontFiles.set(familyKey, assetPath)
    }
    // internalName/ascent/descent/format aren't read by the Android app
    // itself (Compose loads the font file directly, no family-name
    // matching needed) - included anyway so the export stays self-
    // contained for hil/android/orchestrator.js, which renders the same
    // reference via the designer's app/test-render harness and needs the
    // same font metadata that harness's ctx.font/baseline math uses.
    return {
      id: font.id,
      displayName: font.displayName,
      size: font.size,
      path: assetPath,
      internalName: familyKey,
      ascent: font.ascent,
      descent: font.descent,
      // What the browser measured this face's capitals at when it was added.
      // The app's own level indicator builds its header line from this
      // (LevelShape.kt's fontMetricsOf), so leaving it out put the phone's
      // text a row off the reference image. A DDF-declared font has none,
      // and both sides then fall back to four fifths of the size.
      baselineOffset: font.baselineOffset,
      format: "ttf" as const,
    }
  })

  // A Switch's state icons, baked.
  //
  // Every other icon in this bundle is an SVG the app hands to its image
  // loader. A Switch's cannot be: it is drawn in an ink that follows from the
  // state (the container's ink where the state is not the chosen one, the
  // pill's where it is), at a size that follows from the object's font, and
  // with its own margin trimmed away so the ink stands on the text's baseline
  // rather than floating above it (rasterisedIconOnBaseline). All of that is
  // rules this repo owns, and a second implementation of them in the app
  // would be a second set of pixels to keep in step.
  //
  // So it is baked here, through the preview's own rasteriser, exactly the
  // way lib/asset-export.ts bakes the same icons for a firmware: what the
  // phone blits and what the designer drew are then the same pixels, and the
  // app's job is a blit. Two variants per state, because the ink differs.
  const bakedFiles = new Map<string, string>() // bake key -> asset path
  // `${screenId}:${objectId}:${index}:normal|active` -> asset path. Per screen: a
  // master's objects are drawn in each screen's theme, so the same object is
  // another picture on another screen (review, 2026-09-25).
  const bakedIcons = new Map<string, string>()
  const bakeIcon = async (assetId: string | undefined, size: number, ink: string): Promise<string | undefined> => {
    if (!assetId || size <= 0) return undefined
    const asset = project.assets.find((a) => a.id === assetId && a.type === "icon")
    if (!asset?.data) return undefined
    const bakeKey = `${assetId}@${size}@${ink}`
    const already = bakedFiles.get(bakeKey)
    if (already) return already

    const canvas = document.createElement("canvas")
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) return undefined
    const img = new Image()
    await new Promise<void>((resolve) => {
      img.onload = () => resolve()
      img.onerror = () => resolve()
      img.src = buttonIconUrl(asset)
    })
    if (img.naturalWidth === 0) return undefined
    const key = buttonIconKey(asset.id)
    const raster = rasterisedIconOnBaseline(img, size, size, key)
    if (!raster) return undefined
    // Transparent everywhere the icon is not: the app draws this over the
    // pill or the knob, so the backdrop is not baked in (a firmware's is,
    // because it blits opaque bitmaps).
    ctx.drawImage(colouredIcon(raster, key, ink), 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/png"))
    if (!blob) return undefined
    const filename = `icons/${bakeKey.replace(/[^a-zA-Z0-9_-]/g, "-")}.png`
    assets.file(filename, new Uint8Array(await blob.arrayBuffer()))
    const assetPath = `assets/${filename}`
    bakedFiles.set(bakeKey, assetPath)
    return assetPath
  }

  const everyObject = (objects: any[]): any[] =>
    (objects || []).flatMap((obj) => [obj, ...everyObject(obj.children)])

  /**
   * A SoftwareButton as the app draws it (docs/2026-11-04-native-buttons.md):
   * its look - both faces, where icon and label go (lib/button-shape.ts) - and
   * with an icon, the icon square as the designer draws it in each face. The
   * same fields a firmware gets. Until 2026-11-04 the whole button was two
   * pictures; the app now draws the pill with the integer rasteriser the
   * Switch already uses, so the edge is the same pixels as the designer's.
   */
  const drawnButtons = new Map<string, any>() // `${screenId}:${objectId}[:dark]`
  const bakeButton = async (obj: any, background: string, screenId: string, dark: boolean): Promise<void> => {
    const w = Math.max(1, Math.round(obj.width))
    const h = Math.max(1, Math.round(obj.height))
    const x = Math.round(obj.x)
    const y = Math.round(obj.y)

    let icon: HTMLImageElement | null = null
    const asset = obj.properties?.iconAssetId
      ? project.assets.find((a: any) => a.id === obj.properties.iconAssetId && a.type === "icon")
      : null
    if (asset?.data) {
      const img = new Image()
      await new Promise<void>((resolve) => {
        img.onload = () => resolve()
        img.onerror = () => resolve()
        img.src = buttonIconUrl(asset)
      })
      if (img.naturalWidth > 0) icon = img
    }

    const radiusPx = buttonRadiusPxOf(project.settings)
    const bdfFontCache = new Map<string, any>()
    const drawState = (pressed: boolean) => {
      const canvas = document.createElement("canvas")
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!
      ctx.translate(-x, -y)
      const layout = drawSoftwareButton({ ctx, obj, fonts: project.fonts || [], bdfFontCache, colorDepth: "24bit", background, pressed, icon, radiusPx })
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      return { canvas, placed: layout }
    }
    const iconPng = async (canvas: HTMLCanvasElement, box: { x: number; y: number; size: number }, pressed: boolean) => {
      const square = document.createElement("canvas")
      square.width = box.size
      square.height = box.size
      square.getContext("2d", { willReadFrequently: true })!.drawImage(canvas, box.x, box.y, box.size, box.size, 0, 0, box.size, box.size)
      const blob = await new Promise<Blob | null>((resolve) => square.toBlob((b) => resolve(b), "image/png"))
      if (!blob) return undefined
      const filename = `buttons/${screenId}_${obj.id}-icon${pressed ? "-pressed" : ""}.png`.replace(/[^a-zA-Z0-9_./-]/g, "-")
      return { bytes: new Uint8Array(await blob.arrayBuffer()), filename }
    }

    const normal = drawState(false)
    const pressed = drawState(true)
    const faces = buttonFaces(obj, background, "24bit", radiusPx)
    const layout = normal.placed
    const entry: any = {
      look: {
        normal: faces.normal,
        pressed: faces.pressed,
        textX: layout.textX,
        baseline: layout.baseline,
        clipX: layout.clipX,
        clipW: layout.clipW,
        ...(layout.icon ? { icon: layout.icon } : {}),
      },
    }
    if (layout.icon) {
      const a = await iconPng(normal.canvas, layout.icon, false)
      const b = await iconPng(pressed.canvas, layout.icon, true)
      if (a) entry.iconPath = await writeBake(a.filename, a.bytes, dark)
      const same = !!a && !!b && a.bytes.length === b.bytes.length && a.bytes.every((v, i) => v === b.bytes[i])
      if (a && b && !same) entry.iconPathPressed = await writeBake(b.filename, b.bytes, dark)
    }
    drawnButtons.set(`${screenId}:${obj.id}${dark ? ":dark" : ""}`, entry)
  }

  /**
   * A Toggle Button as the app draws it (docs/2026-11-06-toggle-button.md):
   * the firmware's fields - a look per state, «none», the ring - and each
   * state's icon square as the designer draws it, normal and pressed.
   */
  const drawnToggles = new Map<string, any>() // `${screenId}:${objectId}[:dark]`
  const bakeToggle = async (original: any, background: string, screenId: string, dark: boolean): Promise<void> => {
    const radius = buttonRadiusPxOf(project.settings)
    const obj =
      typeof original.properties?.buttonRadius === "number" || radius === undefined
        ? original
        : { ...original, properties: { ...original.properties, buttonRadius: radius } }
    const w = Math.max(1, Math.round(obj.width))
    const h = Math.max(1, Math.round(obj.height))
    const x = Math.round(obj.x)
    const y = Math.round(obj.y)
    const states: any[] = obj.properties?.states || []
    const iconImageCache = new Map<string, HTMLImageElement>()
    for (const state of states) {
      const asset = state.iconAssetId ? project.assets.find((a: any) => a.id === state.iconAssetId && a.type === "icon") : null
      if (!asset?.data || iconImageCache.has(buttonIconKey(asset.id))) continue
      const img = new Image()
      await new Promise<void>((resolve) => {
        img.onload = () => resolve()
        img.onerror = () => resolve()
        img.src = buttonIconUrl(asset)
      })
      if (img.naturalWidth > 0) iconImageCache.set(buttonIconKey(asset.id), img)
    }
    const bdfFontCache = new Map<string, any>()
    const draw = (forceState: number, pressed: boolean) => {
      const canvas = document.createElement("canvas")
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!
      ctx.fillStyle = background
      ctx.fillRect(0, 0, w, h)
      ctx.translate(-x, -y)
      const looks = renderToggleButton({
        ctx,
        obj,
        fonts: project.fonts || [],
        projectAssets: project.assets || [],
        iconImageCache,
        bdfFontCache,
        getPreviewValueFromTopic: () => "",
        requestRedraw: () => {},
        colorDepth: "24bit",
        screenBackgroundColor: background,
        pressed,
        forceState,
      })
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      return { canvas, looks }
    }
    const png = async (canvas: HTMLCanvasElement, box: { x: number; y: number; size: number }, name: string) => {
      const square = document.createElement("canvas")
      square.width = box.size
      square.height = box.size
      square.getContext("2d", { willReadFrequently: true })!.drawImage(canvas, box.x, box.y, box.size, box.size, 0, 0, box.size, box.size)
      const blob = await new Promise<Blob | null>((resolve) => square.toBlob((b) => resolve(b), "image/png"))
      return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), filename: `buttons/${name}.png`.replace(/[^a-zA-Z0-9_./-]/g, "-") } : undefined
    }
    const { looks } = draw(-1, false)
    const icons: ({ iconPath?: string; iconPathPressed?: string } | null)[] = []
    for (let i = 0; i < states.length; i++) {
      const box = looks.states[i]?.icon
      if (!box || !states[i].iconAssetId) {
        icons.push(null)
        continue
      }
      const a = await png(draw(i, false).canvas, box, `${screenId}_${obj.id}-toggle-${i}`)
      const b = await png(draw(i, true).canvas, box, `${screenId}_${obj.id}-toggle-${i}-pressed`)
      const entry: { iconPath?: string; iconPathPressed?: string } = {}
      if (a) entry.iconPath = await writeBake(a.filename, a.bytes, dark)
      const same = !!a && !!b && a.bytes.length === b.bytes.length && a.bytes.every((v, k) => v === b.bytes[k])
      if (a && b && !same) entry.iconPathPressed = await writeBake(b.filename, b.bytes, dark)
      icons.push(entry)
    }
    drawnToggles.set(`${screenId}:${obj.id}${dark ? ":dark" : ""}`, { looks: looks.states, noneLook: looks.none, ring: looks.ring, icons })
  }

  // Each screen's bakes twice, light and dark, through the same code - the
  // dark pass from the dark objects and background, its results keyed with
  // ":dark". Icons are content-keyed (asset, size, ink), so a dark icon that
  // comes out the same is the same file without further ado.
  const passes = resolvedScreens.flatMap((r) => [
    { screen: r.screen, objects: r.objects, backgroundColor: r.backgroundColor, dark: false },
    { screen: r.screen, objects: r.darkObjects, backgroundColor: r.backgroundColorDark, dark: true },
  ])
  for (const { screen, objects, backgroundColor, dark } of passes) {
    const variant = dark ? ":dark" : ""
    for (const obj of everyObject(objects)) {
      if (obj.type === "button") {
        await bakeButton(obj, backgroundColor, screen.id, dark)
        continue
      }
      if (obj.type === "toggle-button") {
        await bakeToggle(obj, backgroundColor, screen.id, dark)
        continue
      }
      if (!isSwitchType(obj.type)) continue
      const states = obj.properties?.states || []
      if (states.length === 0) continue
      const knobForm = switchForm(obj) === "knob"
      const look = switchLook(obj, backgroundColor, "24bit")
      const knobOn = switchKnobLook(obj, backgroundColor, "24bit", true)
      const knobOff = switchKnobLook(obj, backgroundColor, "24bit", false)
      // The size each form actually draws at: a capital's height inside a
      // button, three fifths of the knob on a switch - the latter through
      // switchKnobIcon rather than worked out again here, since that is the
      // rule the app blits the bitmap by.
      const size = knobForm
        ? switchKnobIcon(switchKnob(obj, states.length, 0, { on: true })).w
        : Math.max(1, switchFontMetrics(obj, project.fonts).capHeight)
      const normalInk = knobForm ? knobOff.onKnob : look.onSurface
      const activeInk = knobForm ? knobOn.onKnob : look.onChosen
      for (let i = 0; i < states.length; i++) {
        const state = states[i]
        const normal = await bakeIcon(state.iconAssetId, size, normalInk)
        const active = await bakeIcon(state.activeIconAssetId ?? state.iconAssetId, size, activeInk)
        if (normal) bakedIcons.set(`${screen.id}:${obj.id}:${i}:normal${variant}`, normal)
        if (active) bakedIcons.set(`${screen.id}:${obj.id}:${i}:active${variant}`, active)
      }
    }
  }

  // One object as the app gets it - a text's two readings, icon paths, a
  // switch state's and a button's bakes - keyed by the screen (or navigator
  // entry, lib/navigator-entries.ts entryKey) its bakes were made for.
  const appObject = (original: any, keyId: string): any => {
    // A Bar or Slider has no name or icon of its own any more
    // (2026-09-29). Loading a project drops them (migrateObjects); this
    // drops them again for one that reached the export another way, so a
    // device never draws a header the preview does not.
    const obj = isLevelType(original.type) ? withoutLevelHeader(original) : original
    // {project:name} is fixed at export and written in; every other
    // placeholder goes to the device as written, for it to resolve
    // live (docs/2026-09-25-text-placeholders.md). Live values go as
    // the placeholders that say the same, until devices read them
    // (lib/object-text.ts exportedTextProperties).
    if (obj.type === "text") {
      return { ...obj, properties: exportedTextProperties(obj, project) }
    }
    // The energy diagram's data (device contract 2.8); each node's icon per
    // look as the app takes any icon, an SVG tinted light and dark.
    if (obj.type === "chart") return { ...obj, properties: normalizeChart(obj.properties) }
    if (obj.type === "energy-diagram") {
      const dark = darkVariantOf(obj.properties)
      return exportedEnergyDiagram(obj, project, (_key, node, look) => {
        const path = iconPathFor(node.iconAssetId, iconLookColour(obj.properties, node, look))
        const darkNode = (dark.nodes as EnergyNode[] | undefined)?.find((n) => n.id === node.id) ?? node
        return path ? { path, pathDark: iconPathFor(node.iconAssetId, iconLookColour(dark, darkNode, look)) } : undefined
      })
    }
    if (isSwitchType(obj.type) && obj.properties.states) {
      return {
        ...obj,
        properties: {
          ...obj.properties,
          states: obj.properties.states.map((state: any, index: number) => ({
            ...state,
            // The two baked variants, not the SVG: `path` is this state
            // drawn in the ink it takes when it is not the chosen one,
            // `activePath` the same picture (or the author's second
            // one) in the ink it takes when it is. The app picks by
            // which state is chosen and blits; see the baking above.
            path: bakedIcons.get(`${keyId}:${obj.id}:${index}:normal`),
            activePath: bakedIcons.get(`${keyId}:${obj.id}:${index}:active`),
            pathDark: bakedIcons.get(`${keyId}:${obj.id}:${index}:normal:dark`),
            activePathDark: bakedIcons.get(`${keyId}:${obj.id}:${index}:active:dark`),
          })),
        },
      }
    }
    if (obj.type === "toggle-button") {
      // The firmware's fields, dark beside light as on a button.
      const light = drawnToggles.get(`${keyId}:${obj.id}`)
      const darkEntry = drawnToggles.get(`${keyId}:${obj.id}:dark`)
      if (!light) return obj
      return {
        ...obj,
        looks: light.looks,
        noneLook: light.noneLook,
        ring: light.ring,
        ...(darkEntry ? { looksDark: darkEntry.looks, noneLookDark: darkEntry.noneLook, ringDark: darkEntry.ring } : {}),
        properties: {
          ...obj.properties,
          states: (obj.properties.states ?? []).map((state: any, i: number) => {
            const icon = light.icons[i]
            const iconDark = darkEntry?.icons[i]
            return {
              ...state,
              ...(icon?.iconPath ? { iconPath: icon.iconPath } : {}),
              ...(icon?.iconPathPressed ? { iconPathPressed: icon.iconPathPressed } : {}),
              ...(iconDark?.iconPath ? { iconPathDark: iconDark.iconPath } : {}),
              ...(iconDark?.iconPathPressed ? { iconPathPressedDark: iconDark.iconPathPressed } : {}),
            }
          }),
        },
      }
    }
    if (obj.type === "button") {
      // What the app draws it from - the firmware's fields (see above).
      const light = drawnButtons.get(`${keyId}:${obj.id}`)
      const darkEntry = drawnButtons.get(`${keyId}:${obj.id}:dark`)
      if (!light) return obj
      return {
        ...obj,
        ...light,
        ...(darkEntry
          ? {
              // Whole: darkVariantOf swaps `look` for it entire.
              lookDark: darkEntry.look,
              ...(darkEntry.iconPath ? { iconPathDark: darkEntry.iconPath } : {}),
              ...(darkEntry.iconPathPressed ? { iconPathPressedDark: darkEntry.iconPathPressed } : {}),
            }
          : {}),
      }
    }
    if (obj.type === "icon") {
      // A live icon: each icon result as its own tinted SVG.
      const liveValue = liveIconValue(obj)
      const withPaths = (result: any) =>
        result?.kind === "icon" && result.icon
          ? {
              ...result,
              path: iconPathFor(result.icon, obj.properties.iconColor, obj.properties.iconColorFlatten),
              pathDark: iconPathFor(result.icon, obj.properties.iconColorDark ?? obj.properties.iconColor, obj.properties.iconColorFlatten),
            }
          : result
      const properties = liveValue
        ? {
            ...obj.properties,
            liveValues: (obj.properties.liveValues ?? []).map((lv: any) =>
              lv.id !== liveValue.id
                ? lv
                : {
                    ...lv,
                    rules: lv.rules.map((rule: any) => ({ ...rule, result: withPaths(rule.result) })),
                    ...(lv.otherwise ? { otherwise: withPaths(lv.otherwise) } : {}),
                    ...(lv.noValueYet ? { noValueYet: withPaths(lv.noValueYet) } : {}),
                  },
            ),
          }
        : obj.properties
      return {
        ...obj,
        properties,
        path: iconPathFor(
          obj.properties.assetId,
          obj.properties.iconColor,
          obj.properties.iconColorFlatten,
        ),
        pathDark: iconPathFor(
          obj.properties.assetId,
          obj.properties.iconColorDark ?? obj.properties.iconColor,
          obj.properties.iconColorFlatten,
        ),
      }
    }
    return obj
  }

  // The navigators (docs/2026-10-08-navigator.md, device contract 2.7), as
  // for a board: each once, its entries as objects; icons as tinted SVGs.
  const navigators = navigatorsOf(project).map(({ master, navigator }) => {
    const nav = applyThemeWithDark([navigator], themeFor(master, project.screens), "24bit")[0]
    const { layout, themeSwitch } = exportBar(project, nav)
    const { width, height } = entrySize(layout)
    const look = entryLook(nav, project.fonts ?? [])
    const darkLook = entryLook({ ...nav, properties: darkProperties(nav.properties) }, project.fonts ?? [])
    const entryObjects = (screen: any, active: boolean) =>
      withDarkColours(navigatorEntryObjects(screen, width, height, look, active), navigatorEntryObjects(screen, width, height, darkLook, active)).map((o) =>
        appObject(o, entryKey(master.id, screen.id, active)),
      )
    // The way back (§2.10): its one entry as long as the strip, baked by its own key.
    const backObjects = (edge: any) => {
      const { layout: backLayout } = exportBackBar(project, nav)
      const size = entrySize(backLayout)
      return withDarkColours(
        navigatorEntryObjects(backEntryScreen(edge), size.width, size.height, look, false),
        navigatorEntryObjects(backEntryScreen(edge), size.width, size.height, darkLook, false),
      ).map((o) => appObject(o, backEntryKey(master.id, edge)))
    }
    // The light/dark switch (§2.7, generation 1.6), as for a board.
    const switchObjects = () =>
      themeSwitch
        ? withDarkColours(themeSwitchObjects(themeSwitch.width, themeSwitch.height, look), themeSwitchObjects(themeSwitch.width, themeSwitch.height, darkLook)).map((o) =>
            appObject(o, themeSwitchKey(master.id)),
          )
        : []
    return {
      id: navigator.id,
      edge: nav.properties.edge ?? "left",
      thickness: layout.horizontal ? layout.strip.height : layout.strip.width,
      entryLength: layout.entryLength,
      backgroundColor: nav.properties.backgroundColor,
      ...(nav.properties.backgroundColorDark ? { backgroundColorDark: nav.properties.backgroundColorDark } : {}),
      // The line towards the screen: missing here until 2026-10-11, so the
      // app, which draws it, never got it.
      ...(nav.properties.borderColor && nav.properties.borderColor !== "transparent" ? { borderColor: nav.properties.borderColor } : {}),
      ...(nav.properties.borderColorDark && nav.properties.borderColorDark !== "transparent" ? { borderColorDark: nav.properties.borderColorDark } : {}),
      ...(themeSwitch
        ? { themeSwitch: { at: themeSwitchAt(nav), length: layout.horizontal ? themeSwitch.width : themeSwitch.height, objects: switchObjects() } }
        : {}),
      entries: navigatorScreens(project.screens).map((screen) => ({
        screenId: screen.id,
        normal: entryObjects(screen, false),
        active: entryObjects(screen, true),
      })),
      // The way back (§2.10): on a screen off the main row the one entry, by
      // the way its arrow points.
      ...(backArrowEdges(project.screens).length > 0
        ? { back: Object.fromEntries(backArrowEdges(project.screens).map((edge) => [edge, backObjects(edge)])) }
        : {}),
    }
  })

  // Styled gauges and bars (device contract §2.15): each face baked as a
  // PNG against its screen's colour, light - a styled face looks the same in
  // dark (docs/2026-11-23-instrument-styles.md). Worked out here, before the
  // JSON, because baking a PNG waits.
  if (instrumentFeature(project as any) || projectHasClock(project as any)) await whenInstrumentFontsReady()
  const instruments = new Map<string, any>()
  // A Clock's face, hands and texts the same way (lib/clock-export.ts, §2.17).
  const clocks = new Map<string, any>()
  for (const { screen, jsonObjects, backgroundColor } of resolvedScreens) {
    const walk = async (objects: any[]) => {
      for (const o of objects ?? []) {
        if (o.type === "clock") {
          const exported = await exportedClockPng(o, backgroundColor || "#ffffff", project.settings?.dateLanguage)
          if (exported) {
            if (exported.file) assets.file(exported.file.name.replace(/^assets\//, ""), exported.file.data)
            for (const extra of exported.extraFiles) assets.file(extra.name.replace(/^assets\//, ""), extra.data)
            clocks.set(`${screen.id}:${o.id}`, exported.clock)
          }
        }
        if (isStyledInstrument(o)) {
          const exported = await exportedInstrumentPng(o, backgroundColor || "#ffffff")
          if (exported) {
            assets.file(exported.file.name.replace(/^assets\//, ""), exported.file.data)
            for (const extra of exported.extraFiles) assets.file(extra.name.replace(/^assets\//, ""), extra.data)
            instruments.set(`${screen.id}:${o.id}`, exported.instrument)
          }
        }
        if (o.children) await walk(o.children)
      }
    }
    await walk(jsonObjects)
  }
  const withInstrument = (obj: any, screenId: string) => {
    const clock = clocks.get(`${screenId}:${obj.id}`)
    // Style Text has no background of its own (render-clock.ts renderClockText).
    if (clock) return clock.style === "text" ? { ...obj, properties: { ...obj.properties, backgroundColor: "transparent" }, clock } : { ...obj, clock }
    const instrument = instruments.get(`${screenId}:${obj.id}`)
    return instrument ? { ...obj, instrument } : obj
  }

  const exportProject = {
    platform: "android",
    // Which phone it is made for, so the app can say so when a project made
    // for another one is loaded on it (schaltli-android#3).
    deviceId: project.settings.deviceId,
    deviceName: project.settings.deviceName,
    name: project.name,
    screenWidth: project.screenWidth,
    screenHeight: project.screenHeight,
    // Stated rather than assumed. The app softens a pill's edges only at 24
    // bit and keeps whole pixels below it (docs/2026-09-22-pill-raster.md),
    // and until this line the gate read a default because nothing wrote the
    // field. It is always "24bit" here today - a phone has no other kind of
    // screen - but a rule that depends on a value nobody sends is a rule
    // waiting to be wrong.
    colorDepth: "24bit",
    // Which way up the device is meant to be, exactly as the firmware bundle
    // carries it (lib/project-zip.ts). screenWidth/Height above are already
    // the post-rotation values, but they cannot say this on their own: a
    // quarter turn swaps them and a half turn does not, so 0 and 180 are the
    // same pair of numbers. The app holds its activity in the matching one of
    // the four orientations rather than following the phone's sensor - a
    // panel is mounted, not held.
    rotation: project.settings.rotation ?? 0,
    fonts: fontEntries,
    // Every topic a text's placeholder names is declared, and the project's
    // two separators go along: a device resolves the placeholders itself
    // (docs/2026-10-05-placeholder-devices.md) and keeps values only for
    // declared topics.
    topics: exportedTopics(project),
    ...(navigators.length > 0 ? { navigators } : {}),
    // The screen graph, as in the device zip (lib/project-zip.ts).
    mainRow: mainRow(project.screens).map((screen) => screen.id),
    ...((project.combinedTopics ?? []).length > 0 ? { combinedTopics: evaluationOrder(project.combinedTopics ?? []).order } : {}),
    decimalSeparator: projectSeparators(project.settings).decimal,
    thousandsSeparator: projectSeparators(project.settings).thousands,
    // The names a Clock writes dates with (§2.17), only where there is one.
    ...(projectHasClock(project as any) ? { dateNames: exportedDateNames(project.settings?.dateLanguage) } : {}),
    // The PIN that guards the app's settings, as in the device zip (device
    // contract §2.16, lib/device-settings.ts); absent for none.
    ...(exportedSettingsPin(project.settings.settingsPin) ? { settingsPin: exportedSettingsPin(project.settings.settingsPin) } : {}),
    screens: resolvedScreens.map(({ screen, masterScreen, jsonObjects, backgroundColor, backgroundColorDark }) => {

      // Every button the screen or its master says anything about. The
      // device-side list (four swipe ids on a touch device, see
      // lib/device-description.ts) is not consulted: a binding that exists
      // is a binding the author made, and an id this platform never reports
      // simply never fires.
      // And the four swipes of a screen in the graph, which a neighbour
      // fills where nobody bound them (lib/screen-graph.ts).
      const buttonIds = new Set([
        ...Object.keys(screen.buttonActions ?? {}),
        ...Object.keys(masterScreen?.buttonActions ?? {}),
        ...(isInGraph(project.screens, screen.id) ? ["swipe-left", "swipe-right", "swipe-up", "swipe-down"] : []),
      ])
      const buttonActions: Record<string, unknown> = {}
      for (const buttonId of buttonIds) {
        // Resolves local-override, then master, then nothing - and resolves
        // the explicit "none" away to nothing, which an absent key already
        // means to every consumer.
        const action = exportedButtonAction(screen, masterScreen, buttonId, project.screens)
        if (action) buttonActions[buttonId] = action
      }
      const neighbours = neighboursOf(project.screens, screen.id)

      return {
        id: screen.id,
        name: screen.name,
        backgroundColor,
        backgroundColorDark,
        // The pull tab's colour (§2.10), as in the device zip.
        pullTabColor: pullTabColor(resolveColor("textMuted", themeFor(screen, project.screens), "light", "24bit"), backgroundColor, "24bit"),
        pullTabColorDark: pullTabColor(resolveColor("textMuted", themeFor(screen, project.screens), "dark", "24bit"), backgroundColorDark, "24bit"),
        // Which navigator it shows, and whether it is out of the paging.
        navigatorId: masterScreen?.objects.find((o: any) => o.type === "navigator")?.id,
        // A docked screen is out of the paging as a hidden one is.
        hidden: screen.hidden || !!screen.dock || undefined,
        neighbours: Object.keys(neighbours).length > 0 ? neighbours : undefined,
        back: backOf(project.screens, screen.id),
        timeRange: screen.timeRange,
        buttonActions: Object.keys(buttonActions).length > 0 ? buttonActions : undefined,
        // Deep, not just the top level: a Switch or an MQTTIconField inside
        // a tab-control's panel needs its icon paths written back exactly as
        // one at the top level does. The firmware export learned this on
        // 2026-08-27, when the bitmaps were baked but the paths pointing at
        // them stayed empty for everything inside a container.
        // The navigator goes once, in navigators[]; a screen names it.
        objects: mapObjectsDeep(
          jsonObjects.filter((o: any) => o.type !== "navigator"),
          (original: any) =>
            withInstrument(withExportedGuard(appObject(original, screen.id), project.fonts ?? [], Number(project.settings?.pixelsPerMm) || undefined), screen.id),
        ),
      }
    }),
    exportedAt: new Date().toISOString(),
  }

  zip.file("project.json", JSON.stringify(withPopupsApart(exportProject, project, "24bit"), null, 2))

  return zip.generateAsync({ type: "blob" })
}
