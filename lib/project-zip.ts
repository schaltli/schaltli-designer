// The non-Android project zip assembly, extracted from
// components/export-dialog.tsx (2026-08-01) so components/deploy-dialog.tsx
// can build the exact same zip a manual "Export Project" download would
// produce, without duplicating this logic. Android projects use a
// different bundle entirely (lib/android-export.ts's exportAndroidProject)
// and are out of scope for the MQTT deploy flow - see the deploy plan's
// scope note.

import { exportedSettingsPin } from "@/lib/device-settings"
import { dedupAssets, withMovedAssets } from "@/lib/asset-dedup"
import { withExportedGuard } from "@/lib/guard"
import { exportedInstrument, instrumentFeature } from "@/lib/instrument-export"
import { exportedClock, exportedDateNames, projectHasClock } from "@/lib/clock-export"
import { whenInstrumentFontsReady } from "@/lib/instrument-fonts"
import { slimFontData } from "@/lib/project-font-data"
import { assertCombinedExportable } from "@/lib/combined-topics"
import { applyColorDepth } from "@/lib/color-depth"
import type { HardwareButtonAction, Project } from "@/components/project-editor"
import JSZip from "jszip"
import { AssetExporter, switchStateKey, type AssetExportOptions } from "@/lib/asset-export"
import { mergeMasterAndScreenObjects } from "@/lib/object-order"
import { mapObjectsDeep } from "@/lib/object-tree"
import { exportedButtonAction, resolveMasterScreen } from "@/lib/hardware-button-actions"
import { resolveBackgroundColor } from "@/lib/master-screen"
import { projectSeparators } from "@/lib/placeholders"
import { exportedTextProperties, liveIconBranches, liveIconValue, withLiveIconFallbacks } from "@/lib/object-text"
import { evaluationOrder } from "@/lib/combined-topics"
import { exportedTopics } from "@/lib/render-screen"
import { SYSTEM_GENERATION_STRING } from "@/lib/system-generation"
import { withIntegerProjectGeometry } from "@/lib/integer-geometry"
import { dissolveGroupsInProject } from "@/lib/object-groups"
import { exportedEnergyDiagram } from "@/lib/energy-diagram-object"
import { normalizeChart } from "@/lib/chart"
import { isLevelType, isSwitchType, withoutLevelHeader } from "@/lib/object-types"
import { applyTheme, applyThemeWithDark, assertDeviceColours, resolveColor, themeFor } from "@/lib/themes"
import { withPopupsApart, withoutDeadPopupActions } from "@/lib/popup"
import { backArrowEdges, backEntryKey, backEntryScreen, darkProperties, exportBackBar, entryKey, entryLook, entrySize, exportBar, navigatorEntryObjects, navigatorsOf, themeSwitchAt, themeSwitchKey, themeSwitchObjects, withBackArrowAssets, withDarkColours, withThemeSwitchAssets } from "@/lib/navigator-entries"
import { navigatorScreens } from "@/lib/navigator"
import { backOf, mainRow, neighboursOf } from "@/lib/screen-graph"
import { pullTabColor } from "@/lib/pull-tabs"

// PROJECT_SCHEMA_VERSION and EXPORT_SCHEMA_VERSION lived here until
// 2026-08-19. Both are now the single SYSTEM_GENERATION in
// lib/system-generation.ts, written as `systemGeneration` into both the
// editable project file and the device export - see that module's comment
// and docs/nested-provenance.md's "Version compatibility".

// Builds exactly the zip "Download Project" (project-editor.tsx's
// downloadProject) writes: project.json (the editable model) + assets/ +
// fonts/ + the embedded DDF as _source/ddf.zip (zip-in-zip, docs/nested-
// provenance.md's "Nesting is zip-in-zip" decision). Extracted out of
// downloadProject (2026-08-15) so buildDeviceProjectZip() below can embed
// this exact same artifact into a device export as _source/project.zip -
// the other half of nested provenance, without which a device has nothing
// editable to hand back on recovery.
/**
 * `withoutDdf`: leave _source/ddf.zip out, for a copy that goes to the very
 * device whose DDF it is (buildDeviceProjectZip). Recovered from there, the
 * designer takes the DDF the device announces itself (resolveDeviceForProject,
 * the path every project without an embedded DDF takes) - and with the
 * colour boards' 4-bit fonts that DDF is a megabyte (docs/2026-11-01-4bit-fonts.md,
 * decision 12).
 */
export async function buildEditableProjectZip(project: Project, options: { withoutDdf?: boolean } = {}): Promise<Blob> {
  // Kept out of projectData/project.json - it lives as its own zip entry
  // below (_source/ddf.zip), not duplicated as base64 text inside the JSON.
  // `version` is a dead field this format used to write next to
  // schemaVersion (removed 2026-08-19, read by nothing); stripped rather
  // than merely no longer written, because uploadProject() keeps unknown
  // top-level keys on the in-memory project, so the spread below would
  // otherwise round-trip it out of every pre-2026-08-19 project forever.
  // Not in the Project type at all, hence the cast.
  const { embeddedDdfZipBase64, version: _deadVersionField, ...projectWithoutEmbeddedDdf } =
    project as Project & { version?: string }
  const projectData = {
    ...projectWithoutEmbeddedDdf,
    // Modify assets to remove data field and add path field
    assets: project.assets.map((asset, index) => {
      // Get proper file extension based on MIME type
      let extension = "bin"
      if (asset.data.startsWith("data:")) {
        const [header] = asset.data.split(",")
        const mimeType = header.match(/data:([^;]+)/)?.[1] || "application/octet-stream"

        if (mimeType.includes("svg")) {
          extension = "svg"
        } else if (mimeType.includes("png")) {
          extension = "png"
        } else if (mimeType.includes("jpeg") || mimeType.includes("jpg")) {
          extension = "jpg"
        } else if (mimeType.includes("gif")) {
          extension = "gif"
        } else if (mimeType.includes("webp")) {
          extension = "webp"
        } else if (mimeType.includes("bmp")) {
          extension = "bmp"
        } else if (mimeType.includes("tiff")) {
          extension = "tiff"
        }
      }

      // Create a meaningful filename
      let fileName = asset.name
      fileName = fileName.replace(/[^a-zA-Z0-9\-_\s]/g, "").trim()

      if (!fileName || fileName.length < 2) {
        fileName = `${asset.type}_${index + 1}`
      }

      if (!fileName.toLowerCase().endsWith(`.${extension}`)) {
        fileName = `${fileName}.${extension}`
      }

      // Return asset without data field, but with path field
      return {
        id: asset.id,
        name: asset.name,
        type: asset.type,
        size: asset.size,
        path: `assets/${fileName}`, // Added path field pointing to assets folder
      }
    }),
    fonts: (project.fonts || []).map((font) => {
      // BDF font model: {id,name,displayName,path,size,data,internalName,ascent,descent}
      return {
        id: font.id,
        name: font.name,
        displayName: font.displayName,
        path: font.path,
        size: font.size,
        internalName: font.internalName,
        ascent: font.ascent,
        descent: font.descent,
        // For text styles (docs/2026-09-30-size-scale.md). Undefined on a
        // font without them, which JSON leaves out - older files stay as
        // they were.
        family: font.family,
        weight: font.weight,
        // A 4-bit face's depth, capitals and the fonts it replaces
        // (docs/2026-11-01-4bit-fonts.md), left out where absent like the two
        // above.
        bpp: font.bpp,
        capHeight: font.capHeight,
        replaces: font.replaces,
      }
    }),
    hardwareButtons: project.hardwareButtons || [],
    // Include metadata
    exportedAt: new Date().toISOString(),
    systemGeneration: SYSTEM_GENERATION_STRING,
  }

  const zip = new JSZip()
  zip.file("project.json", JSON.stringify(projectData, null, 2))

  // Zip-in-zip, not a flattened merge - see docs/nested-provenance.md's
  // "Nesting is zip-in-zip" decision (2026-08-15). Opaque blob entry, never
  // unpacked into the outer archive's own file tree, so nothing about the
  // DDF can drift and recovery is always "extract one entry" rather than a
  // reconstruction step.
  if (embeddedDdfZipBase64 && !options.withoutDdf) {
    zip.file("_source/ddf.zip", embeddedDdfZipBase64, { base64: true })
  }

  const assetsFolder = zip.folder("assets")
  if (assetsFolder) {
    project.assets.forEach((asset, index) => {
      // Extract the actual file data from data URLs
      if (asset.data.startsWith("data:")) {
        const [header, base64Data] = asset.data.split(",")
        const mimeType = header.match(/data:([^;]+)/)?.[1] || "application/octet-stream"

        // Get proper file extension based on MIME type
        let extension = "bin"
        if (mimeType.includes("svg")) {
          extension = "svg"
        } else if (mimeType.includes("png")) {
          extension = "png"
        } else if (mimeType.includes("jpeg") || mimeType.includes("jpg")) {
          extension = "jpg"
        } else if (mimeType.includes("gif")) {
          extension = "gif"
        } else if (mimeType.includes("webp")) {
          extension = "webp"
        } else if (mimeType.includes("bmp")) {
          extension = "bmp"
        } else if (mimeType.includes("tiff")) {
          extension = "tiff"
        }

        // Create a meaningful filename
        let fileName = asset.name

        // Clean the filename to remove invalid characters
        fileName = fileName.replace(/[^a-zA-Z0-9\-_\s]/g, "").trim()

        // If the name is empty or too generic, use asset type + index
        if (!fileName || fileName.length < 2) {
          fileName = `${asset.type}_${index + 1}`
        }

        // Ensure the filename doesn't already have the extension
        if (!fileName.toLowerCase().endsWith(`.${extension}`)) {
          fileName = `${fileName}.${extension}`
        }

        // Convert base64 to binary and add to zip
        assetsFolder.file(fileName, base64Data, { base64: true })
      } else {
        // Handle non-data URL assets (if any) - save as text files
        const cleanName = asset.name.replace(/[^a-zA-Z0-9\-_\s]/g, "").trim() || `asset_${index + 1}`
        assetsFolder.file(`${cleanName}.txt`, asset.data)
      }
    })
  }

  // Only the fonts the embedded DDF does not hold (lib/project-font-data.ts):
  // opened again, the rest come back from _source/ddf.zip.
  const fontsFolder = zip.folder("fonts")
  const ownFonts = (await slimFontData(project)).fonts
  if (fontsFolder && ownFonts) {
    ownFonts.forEach((font) => {
      // BDF fonts: save the BDF data
      if (font.data && font.path) {
        const fileName = font.path.replace("fonts/", "")
        fontsFolder.file(fileName, font.data)
      }
    })
  }

  // DEFLATE, not JSZip's STORE default - the same oversight
  // buildDeviceProjectZip() had until 2026-08-11. A project zip is
  // dominated by its BDF fonts (569KB of combined-test-project.zip's 674KB)
  // and a large project.json, all of which are text and compress hard:
  // measured 674KB -> 79KB, 88% smaller, on that same fixture. Reading is
  // unaffected either way, since JSZip handles both on load.
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } })
}

// Saves the editable project file, <Name>_project.zip, to the browser's
// downloads - File > Download Project, and the backup taken before a project
// is deleted from the list.
export async function downloadEditableProject(project: Project): Promise<void> {
  const zipBlob = await buildEditableProjectZip(project)
  const url = URL.createObjectURL(zipBlob)
  const link = document.createElement("a")
  link.href = url
  link.download = `${project.name.replace(/[^a-zA-Z0-9]/g, "_")}_project.zip`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

// Wendet `fn` auf jedes Objekt an und steigt dabei in `children` hinab, ohne
// die Baumstruktur zu verlieren.
//

// Deep-copies a value, replacing every string under a colour-named key with
// what applyColorDepth() makes of it. Keys ending in "color" (any case), so
// backgroundColor, borderColor, textColor, fillColor, trackColor,
// markerColor, iconColor and anything added later are all covered without
// naming them.
function quantizeColorsDeep<T>(value: T, colorDepth: string | undefined): T {
  if (!colorDepth || colorDepth === "24bit") return value
  const walk = (node: any, key?: string): any => {
    if (Array.isArray(node)) return node.map((item) => walk(item))
    if (node && typeof node === "object") {
      const out: any = {}
      for (const [k, v] of Object.entries(node)) out[k] = walk(v, k)
      return out
    }
    if (typeof node === "string" && key && /color$/i.test(key)) {
      return applyColorDepth(node, colorDepth)
    }
    return node
  }
  return walk(value) as T
}

// A screen's objects, its master's merged in, with every role resolved for the
// device - light, and at 24 bit each colour's dark value beside it as
// <key>Dark - and checked: what leaves for a device is a hex or "transparent".
function themedObjects(screen: { id: string; name: string; objects: any[]; iconAssetId?: string; iconLive?: any }, masterObjects: any[], theme: ReturnType<typeof themeFor>, colorDepth: string | undefined) {
  const objects = applyThemeWithDark(mergeMasterAndScreenObjects(masterObjects, screen.objects, screen), theme, colorDepth)
  assertDeviceColours(objects, `screen ${screen.name ?? screen.id}`)
  return objects
}

/**
 * `deviceHoldsDdf`: the device this goes to has the project's own DDF (its
 * announced ddfHash is the project's settings.ddfHash), so the recovery copy
 * leaves it out (buildEditableProjectZip, withoutDdf).
 */
export async function buildDeviceProjectZip(rawProject: Project, options: { deviceHoldsDdf?: boolean } = {}): Promise<Blob> {
  // A circular reference among combined topics is refused, naming it
  // (lib/combined-topics.ts).
  assertCombinedExportable(rawProject)
  // A styled face is baked in the style typefaces: never in a fallback
  // (lib/instrument-fonts.ts).
  if (instrumentFeature(rawProject as any) || projectHasClock(rawProject as any)) await whenInstrumentFontsReady()
  // Everything below reads `project`, so this is the one place the rounding
  // has to happen for the bake and the JSON to agree. See
  // withIntegerProjectGeometry.
  //
  // Groups are dissolved first, for the same reason: a device has never
  // heard of one (lib/object-groups.ts), and the bake decides what goes into
  // the background by what is at the top level.
  // The recovery copy under _source/ keeps them, below: it is the project
  // as authored, to be opened in the designer again.
  const authored = withIntegerProjectGeometry(rawProject)
  // A button opening a popup that is not there does nothing (lib/popup.ts).
  // A live icon keeps its live value for a 1.4 device and its Otherwise icon
  // is what a 1.3 device draws (lib/object-text.ts withLiveIconFallbacks).
  // The navigator's light/dark switch draws icons of its own (lib/navigator-entries.ts).
  const project = withBackArrowAssets(withThemeSwitchAssets(withoutDeadPopupActions(dissolveGroupsInProject(withLiveIconFallbacks(authored)))))
  const zip = new JSZip()

  const exportOptions: AssetExportOptions = {
    colorDepth: project.settings.colorDepth || "24bit",
    screenWidth: project.screenWidth,
    screenHeight: project.screenHeight,
    needsPageIconsInSize: project.settings.needsPageIconsInSize,
  }

  // AssetExporter bakes each screen's background color directly from
  // screen.backgroundColor - it has no concept of master-screen
  // inheritance, so a screen relying on that needs it pre-resolved before
  // it ever sees it (same "designer resolves,
  // downstream tooling stays unaware" pattern as button-action inheritance -
  // see lib/hardware-button-actions.ts's header comment). Only used for this
  // call; the screens.map() below resolves the same field again itself
  // for the exported JSON, straight off the original project.
  const projectWithResolvedBackgrounds: Project = {
    ...project,
    screens: project.screens.map((screen) => {
      if (screen.isMaster) return screen
      const masterScreen = resolveMasterScreen(screen, project.screens)
      const color = resolveBackgroundColor(screen, masterScreen).color
      const theme = themeFor(screen, project.screens)
      return {
        ...screen,
        backgroundColor: resolveColor(color, theme, "light", project.settings.colorDepth),
        // What the dark bakes are composited on (24 bit only, where the
        // exporter runs its dark pass at all).
        backgroundColorDark: resolveColor(color, theme, "dark", project.settings.colorDepth),
      }
    }),
  }

  const exporter = new AssetExporter(exportOptions)
  const assetResult = await exporter.exportAssets(projectWithResolvedBackgrounds)

  const assetsFolder = zip.folder("assets")
  if (!assetsFolder) throw new Error("Failed to create assets folder")

  // No flattened background (assets/<screenId>.bmp): no device reads it.
  // Every current firmware - knob, 4.3B and PaperS3 alike - fills the
  // screen colour and draws each object itself (ColorScreenRenderer), and
  // Android has its own backgroundImage. Only the retired schaltli-eink drew
  // it. It was a full-screen bitmap per screen, 389 KB on the knob and
  // 1.15 MB on the 4.3B, and a dark twin would have overrun LittleFS
  // (measured 2026-09-25, docs/2026-09-25-themes-export.md). The exporter
  // still composites it in memory: icons are baked on top of it.
  for (const iconUsage of assetResult.iconUsages) {
    assetsFolder.file(iconUsage.filename, iconUsage.data)
  }
  // A button is drawn by the device (docs/2026-11-04-native-buttons.md);
  // only its icon, where it has one, is a picture.
  for (const button of assetResult.softwareButtons) {
    if (button.iconFilename && button.iconData) assetsFolder.file(button.iconFilename, button.iconData)
    if (button.iconPressedFilename && button.iconPressedData) assetsFolder.file(button.iconPressedFilename, button.iconPressedData)
  }
  // A Toggle Button too: only its states' icons are pictures.
  for (const toggle of assetResult.toggleButtons) {
    for (const icon of toggle.icons) {
      if (!icon) continue
      assetsFolder.file(icon.filename, icon.data)
      if (icon.pressedFilename && icon.pressedData) assetsFolder.file(icon.pressedFilename, icon.pressedData)
    }
  }
  for (const switchIcon of assetResult.switchStateIcons) {
    assetsFolder.file(switchIcon.normalFilename, switchIcon.normalData)
    // Only when the state declares a genuinely different active picture -
    // see SwitchStateIconExport for why there is usually no second file.
    if (switchIcon.activeFilename && switchIcon.activeData) {
      assetsFolder.file(switchIcon.activeFilename, switchIcon.activeData)
    }
  }
  for (const pageIcon of assetResult.pageIcons) {
    assetsFolder.file(pageIcon.filename, pageIcon.data)
  }
  // The dark bakes. One that came out the same as its light file carries the
  // light file's name, so writing it again changes nothing.
  const { dark } = assetResult
  // A dark bake's own name is its light twin's with "-dark" in it. An object
  // whose id already ends in "-dark" could own exactly that name for its
  // light bake; rather than let one picture silently replace the other, the
  // export stops and says which.
  const lightNames = new Set(Object.keys(assetsFolder.files).map((name) => name.replace(/^assets\//, "")))
  const darkNames = [
    ...dark.iconUsages.map((b) => b.filename),
    ...dark.softwareButtons.flatMap((b) => [b.iconFilename ?? "", b.iconPressedFilename ?? ""]),
    ...dark.switchStateIcons.flatMap((b) => [b.normalFilename, b.activeFilename ?? ""]),
    ...dark.toggleButtons.flatMap((b) => b.icons.flatMap((i) => (i ? [i.filename, i.pressedFilename ?? ""] : []))),
  ]
  for (const name of darkNames) {
    if (name && /-dark\.[^./]+$/.test(name) && lightNames.has(name)) {
      throw new Error(
        `Export: the dark picture ${name} has the same name as another object's picture. ` +
          `Rename the object whose id ends in "-dark".`,
      )
    }
  }
  for (const bake of dark.iconUsages) {
    assetsFolder.file(bake.filename, bake.data)
  }
  for (const button of dark.softwareButtons) {
    if (button.iconFilename && button.iconData) assetsFolder.file(button.iconFilename, button.iconData)
    if (button.iconPressedFilename && button.iconPressedData) assetsFolder.file(button.iconPressedFilename, button.iconPressedData)
  }
  for (const toggle of dark.toggleButtons) {
    for (const icon of toggle.icons) {
      if (!icon) continue
      assetsFolder.file(icon.filename, icon.data)
      if (icon.pressedFilename && icon.pressedData) assetsFolder.file(icon.pressedFilename, icon.pressedData)
    }
  }
  for (const switchIcon of dark.switchStateIcons) {
    assetsFolder.file(switchIcon.normalFilename, switchIcon.normalData)
    if (switchIcon.activeFilename && switchIcon.activeData) {
      assetsFolder.file(switchIcon.activeFilename, switchIcon.activeData)
    }
  }

  const pageIconPathMap = new Map<string, string>()
  for (const pageIcon of assetResult.pageIcons) {
    pageIconPathMap.set(pageIcon.screenId, `assets/${pageIcon.filename}`)
  }

  // Keyed by screen *and* object, not by object alone. An object inherited
  // from a master is baked once per screen that shows it - each against that
  // screen's own background, since a bitmap cannot carry transparency - so
  // one object id now maps to several files and only the pairing says which
  // screen gets which.
  const assetKey = (screenId: string, objectId: string) => `${screenId}:${objectId}`

  const iconPathMap = new Map<string, string>()
  for (const iconUsage of assetResult.iconUsages) {
    iconPathMap.set(assetKey(iconUsage.screenId, iconUsage.objectId), `assets/${iconUsage.filename}`)
  }

  // What a device draws a button from: its look, and its icon's pictures.
  const buttonMap = new Map(assetResult.softwareButtons.map((b) => [
    assetKey(b.screenId, b.objectId),
    {
      look: b.look,
      ...(b.iconFilename ? { iconPath: `assets/${b.iconFilename}` } : {}),
      ...(b.iconPressedFilename ? { iconPathPressed: `assets/${b.iconPressedFilename}` } : {}),
    },
  ]))

  // pathActive is omitted rather than pointed at a duplicate of path. The
  // firmware already falls back to path when it is missing (that fallback
  // was written for exports predating the active variant), so an omitted
  // key means "same picture either way" without a second file to ship.
  const switchIconPathMap = new Map<string, { path: string; pathActive?: string }>()
  for (const switchIcon of assetResult.switchStateIcons) {
    switchIconPathMap.set(assetKey(switchIcon.screenId, switchIcon.objectId), {
      path: `assets/${switchIcon.normalFilename}`,
      ...(switchIcon.activeFilename ? { pathActive: `assets/${switchIcon.activeFilename}` } : {}),
    })
  }

  // The dark variant's paths, same keys as the light maps above. Each goes
  // beside its light field as `…Dark` - the one rule of the export
  // (docs/2026-09-25-themes-export.md).
  const iconDarkPathMap = new Map(dark.iconUsages.map((i) => [assetKey(i.screenId, i.objectId), `assets/${i.filename}`]))
  // The dark look: whole, since the app swaps `look` for `lookDark` entire
  // (its darkVariantOf); only the faces' colours differ from the light one.
  const buttonDarkMap = new Map(dark.softwareButtons.map((b) => [
    assetKey(b.screenId, b.objectId),
    {
      lookDark: b.look,
      ...(b.iconFilename ? { iconPathDark: `assets/${b.iconFilename}` } : {}),
      ...(b.iconPressedFilename ? { iconPathPressedDark: `assets/${b.iconPressedFilename}` } : {}),
    },
  ]))
  // A Toggle Button: its looks beside the object, as a button's look is, and
  // each state's icon paths in its state (docs/2026-11-06-toggle-button.md).
  // Dark beside light as `…Dark`, the looks whole, as a button's.
  const toggleMap = new Map(assetResult.toggleButtons.map((t) => [assetKey(t.screenId, t.objectId), t]))
  const toggleDarkMap = new Map(dark.toggleButtons.map((t) => [assetKey(t.screenId, t.objectId), t]))
  const switchIconDarkPathMap = new Map(dark.switchStateIcons.map((i) => [
    assetKey(i.screenId, i.objectId),
    { pathDark: `assets/${i.normalFilename}`, ...(i.activeFilename ? { pathActiveDark: `assets/${i.activeFilename}` } : {}) },
  ]))

  // One object as a device gets it - a text's height and two readings, an
  // icon's baked paths, a button's and a switch state's - keyed by the
  // screen (or navigator entry, lib/navigator-entries.ts entryKey) its
  // bakes were made for.
  // A guarded control carries its geometry (lib/guard.ts, device contract §2.14).
  // A styled gauge or bar its baked face and its needle (lib/instrument-export.ts, §2.15).
  const deviceObject = (original: any, keyId: string): any =>
    withInstrument(
      withExportedGuard(deviceObjectOf(original, keyId), project.fonts ?? [], Number(project.settings?.pixelsPerMm) || undefined),
      keyId,
    )
  // What a styled face's edge pixels are mixed into: the screen's own
  // colour, light (a styled face looks the same in dark, plan decision 1).
  const groundByScreen = new Map(projectWithResolvedBackgrounds.screens.map((s) => [s.id, String(s.backgroundColor || "#ffffff")]))
  const withInstrument = (obj: any, keyId: string): any => {
    // A Clock its face, hands and texts (lib/clock-export.ts, §2.17).
    if (obj.type === "clock") {
      const clock = exportedClock(obj, groundByScreen.get(keyId) ?? "#ffffff", project.settings?.dateLanguage, project.settings?.colorDepth || "24bit")
      if (!clock) return obj
      if (clock.file) assetsFolder.file(clock.file.name.replace(/^assets\//, ""), clock.file.data)
      for (const extra of clock.extraFiles) assetsFolder.file(extra.name.replace(/^assets\//, ""), extra.data)
      // Style Text has no background of its own (render-clock.ts renderClockText).
      if (clock.clock.style === "text") return { ...obj, properties: { ...obj.properties, backgroundColor: "transparent" }, clock: clock.clock }
      return { ...obj, clock: clock.clock }
    }
    const exported = exportedInstrument(obj, groundByScreen.get(keyId) ?? "#ffffff", project.settings?.colorDepth || "24bit")
    if (!exported) return obj
    // Named by content: a second identical face writes the same file again.
    assetsFolder.file(exported.file.name.replace(/^assets\//, ""), exported.file.data)
    for (const extra of exported.extraFiles) assetsFolder.file(extra.name.replace(/^assets\//, ""), extra.data)
    return { ...obj, instrument: exported.instrument }
  }
  const deviceObjectOf = (original: any, keyId: string): any => {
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
      const fontMeta = project.fonts?.find((f: any) => f.id === obj.properties.fontId)
      const height = fontMeta ? fontMeta.size || (fontMeta.ascent || 0) + (fontMeta.descent || 0) : obj.height
      return { ...obj, height, properties: exportedTextProperties(obj, project) }
    }
    // The energy diagram's data, its node icons' bakes beside each look
    // (device contract 2.8).
    // A chart as the spec has it stored (lib/chart.ts), its colours resolved
    // by the theme already.
    if (obj.type === "chart") return { ...obj, properties: normalizeChart(obj.properties) }
    if (obj.type === "energy-diagram") {
      return exportedEnergyDiagram(obj, project, (key) => {
        const path = iconPathMap.get(assetKey(keyId, key))
        return path ? { path, pathDark: iconDarkPathMap.get(assetKey(keyId, key)) } : undefined
      })
    }
    if (obj.type === "icon") {
      // A live icon's results each carry the bitmap baked for them
      // (lib/asset-export.ts, keyed <object>~<branch>).
      const liveValue = liveIconValue(obj)
      const branchPath = (branch: string) => {
        const key = assetKey(keyId, `${obj.id}~${branch}`)
        return iconPathMap.has(key) ? { path: iconPathMap.get(key), pathDark: iconDarkPathMap.get(key) } : {}
      }
      const baked = liveValue
        ? (() => {
            const branches = new Set(liveIconBranches(liveValue).map((b) => b.branch))
            const at = (branch: string, result: any) => (result && branches.has(branch) ? { ...result, ...branchPath(branch) } : result)
            return {
              ...liveValue,
              rules: liveValue.rules.map((rule, i) => ({ ...rule, result: at(`r${i}`, rule.result) })),
              ...(liveValue.otherwise ? { otherwise: at("otherwise", liveValue.otherwise) } : {}),
              ...(liveValue.noValueYet ? { noValueYet: at("noValueYet", liveValue.noValueYet) } : {}),
            }
          })()
        : undefined
      return {
        ...obj,
        ...(baked
          ? { properties: { ...obj.properties, liveValues: (obj.properties.liveValues ?? []).map((lv: any) => (lv.id === baked.id ? baked : lv)) } }
          : {}),
        path: iconPathMap.get(assetKey(keyId, obj.id)) || undefined,
        ...(iconPathMap.has(assetKey(keyId, obj.id))
          ? { pathDark: iconDarkPathMap.get(assetKey(keyId, obj.id)) }
          : {}),
      }
    }
    if (obj.type === "button") {
      const drawn = buttonMap.get(assetKey(keyId, obj.id))
      return { ...obj, ...(drawn ?? {}), ...(drawn ? buttonDarkMap.get(assetKey(keyId, obj.id)) : {}) }
    }
    if (obj.type === "toggle-button") {
      const light = toggleMap.get(assetKey(keyId, obj.id))
      if (!light) return obj
      const darkOne = toggleDarkMap.get(assetKey(keyId, obj.id))
      return {
        ...obj,
        looks: light.looks,
        noneLook: light.noneLook,
        ring: light.ring,
        ...(darkOne ? { looksDark: darkOne.looks, noneLookDark: darkOne.noneLook, ringDark: darkOne.ring } : {}),
        properties: {
          ...obj.properties,
          states: (obj.properties.states ?? []).map((state: any, i: number) => {
            const icon = light.icons[i]
            const iconDark = darkOne?.icons[i]
            return {
              ...state,
              ...(icon ? { iconPath: `assets/${icon.filename}` } : {}),
              ...(icon?.pressedFilename ? { iconPathPressed: `assets/${icon.pressedFilename}` } : {}),
              ...(iconDark ? { iconPathDark: `assets/${iconDark.filename}` } : {}),
              ...(iconDark?.pressedFilename ? { iconPathPressedDark: `assets/${iconDark.pressedFilename}` } : {}),
            }
          }),
        },
      }
    }
    if (isSwitchType(obj.type) && obj.properties.states) {
      return {
        ...obj,
        properties: {
          ...obj.properties,
          states: obj.properties.states.map((state: any, stateIndex: number) => {
            const key = assetKey(keyId, switchStateKey(obj, state, stateIndex))
            const iconPaths = switchIconPathMap.get(key)
            return {
              ...state,
              path: iconPaths?.path || undefined,
              pathActive: iconPaths?.pathActive || undefined,
              ...(iconPaths ? switchIconDarkPathMap.get(key) : {}),
            }
          }),
        },
      }
    }
    return obj
  }

  // The navigators (docs/2026-10-08-navigator.md, device contract 2.7): each
  // once, its entries as ordinary objects, normal and active, with the
  // icons baked for them.
  const navigators = navigatorsOf(project).map(({ master, navigator }) => {
    const theme = themeFor(master, project.screens)
    const colorDepth = project.settings.colorDepth
    const nav = applyThemeWithDark([navigator], theme, colorDepth)[0]
    const withDark = colorDepth === undefined || colorDepth === "24bit"
    const { layout, themeSwitch } = exportBar(project, nav)
    const { width, height } = entrySize(layout)
    const look = entryLook(nav, project.fonts ?? [])
    const darkLook = entryLook({ ...nav, properties: darkProperties(nav.properties) }, project.fonts ?? [])
    const entryObjects = (screen: any, active: boolean) => {
      const light = navigatorEntryObjects(screen, width, height, look, active)
      const objects = withDark ? withDarkColours(light, navigatorEntryObjects(screen, width, height, darkLook, active)) : light
      return objects.map((o) => deviceObject(o, entryKey(master.id, screen.id, active)))
    }
    // The way back (§2.10): its one entry as long as the strip, baked by its own key.
    const backObjects = (edge: any) => {
      const { layout: backLayout } = exportBackBar(project, nav)
      const size = entrySize(backLayout)
      const light = navigatorEntryObjects(backEntryScreen(edge), size.width, size.height, look, false)
      const objects = withDark ? withDarkColours(light, navigatorEntryObjects(backEntryScreen(edge), size.width, size.height, darkLook, false)) : light
      return objects.map((o) => deviceObject(o, backEntryKey(master.id, edge)))
    }
    // The light/dark switch (contract 2.7, generation 1.6): its place cut off
    // the strip at `at`, `length` long, its objects relative to that place.
    const switchObjects = () => {
      if (!themeSwitch) return []
      const light = themeSwitchObjects(themeSwitch.width, themeSwitch.height, look)
      const objects = withDark ? withDarkColours(light, themeSwitchObjects(themeSwitch.width, themeSwitch.height, darkLook)) : light
      return objects.map((o) => deviceObject(o, themeSwitchKey(master.id)))
    }
    return {
      id: navigator.id,
      edge: nav.properties.edge ?? "left",
      thickness: layout.horizontal ? layout.strip.height : layout.strip.width,
      entryLength: layout.entryLength,
      backgroundColor: nav.properties.backgroundColor,
      ...(withDark && nav.properties.backgroundColorDark ? { backgroundColorDark: nav.properties.backgroundColorDark } : {}),
      ...(nav.properties.borderColor && nav.properties.borderColor !== "transparent" ? { borderColor: nav.properties.borderColor } : {}),
      ...(withDark && nav.properties.borderColorDark && nav.properties.borderColorDark !== "transparent" ? { borderColorDark: nav.properties.borderColorDark } : {}),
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
  const navigatorOfScreen = (screen: any): string | undefined => {
    const master = resolveMasterScreen(screen, project.screens)
    return master?.objects.find((o: any) => o.type === "navigator")?.id
  }

  const exportProject = {
    name: project.name,
    // The same system generation the editable project file carries - one
    // number for every artifact, see lib/system-generation.ts. Firmware
    // gates on this before touching /PROJECT (ProjectInstaller::
    // peekProjectSchemaVersion(), DeviceInfo.h's EXPORT_SCHEMA_VERSION).
    // NOTE: until that firmware rename lands (the plan's step 8), the
    // device's peek finds no `schemaVersion` field and falls back to 1,
    // which still accepts everything correctly - every artifact is
    // generation 1.x. Do not bump `major` before the firmware side reads
    // this field, or the on-device guard would pass a file it can't read.
    systemGeneration: SYSTEM_GENERATION_STRING,
    // Lets a device reject a project built for a different device type
    // before applying it - see ScreenRenderer/ProjectLoader's DEVICE_ID
    // check on the firmware side.
    deviceId: project.settings.deviceId,
    screenWidth: project.screenWidth,
    screenHeight: project.screenHeight,
    // How the device is physically mounted (0/90/180/270) - see
    // ProjectSettings.rotation in project-editor.tsx. screenWidth/Height
    // above are already the post-rotation (possibly swapped) values; the
    // device still needs this separately to know which of its own
    // setRotation()-equivalent orientations to apply so its own
    // width()/height() end up matching what's exported here.
    rotation: project.settings.rotation ?? 0,
    // adornment (das SVG der Geraeteblende) wird hier bewusst NICHT
    // mitgeliefert. Es kostete rund 5 KB in jedem Export und wurde von
    // niemandem gelesen: die Firmware greift nirgends darauf zu (kein
    // doc["adornment"] im gesamten Quelltext), und sie besitzt es ohnehin
    // schon - sie liefert ihre eigene DDF unter /ddf.zip aus, und dort ist
    // das SVG die Quelle. Im Designer stammt project.adornment ebenfalls
    // aus der DDF (lib/device-description.ts), nicht aus dem Export.
    //
    // Das war keine Kosmetik: am 2026-08-26 blieb das Panel nach dem
    // dritten Screen auf "no project yet" stehen, weil project.json die
    // Speichergrenze des Loaders sprengte. 5 KB davon waren dieses Feld.
    //
    // adornmentDrawingArea bleibt - vier Zahlen, die beschreiben, welcher
    // Teil der Flaeche wirklich sichtbar ist. Das ist Geometrie, die ein
    // kuenftiger Abnehmer braucht, und sie kostet 40 Bytes statt 5000.
    adornmentDrawingArea: project.adornmentDrawingArea,
    // Every topic a text's placeholder names is declared, and the project's
    // two separators go along: a device resolves the placeholders itself
    // (docs/2026-10-05-placeholder-devices.md) and keeps values only for
    // declared topics.
    topics: exportedTopics(project),
    ...(navigators.length > 0 ? { navigators } : {}),
    // The screen graph (docs/2026-10-17-screen-graph.md decision 13): the
    // main row in order, for next and previous. A device computes nothing.
    mainRow: mainRow(project.screens).map((screen) => screen.id),
    // Combined topics in the order a device computes them
    // (lib/combined-topics.ts); a 1.3 device skips the key.
    ...((project.combinedTopics ?? []).length > 0 ? { combinedTopics: evaluationOrder(project.combinedTopics ?? []).order } : {}),
    decimalSeparator: projectSeparators(project.settings).decimal,
    thousandsSeparator: projectSeparators(project.settings).thousands,
    // The names a Clock writes dates with (§2.17), only where there is one.
    ...(projectHasClock(project as any) ? { dateNames: exportedDateNames(project.settings?.dateLanguage) } : {}),
    // The PIN that guards the device's settings (device contract §2.16,
    // lib/device-settings.ts); absent for none, and when it is not a valid
    // one, which the settings dialog never stores.
    ...(exportedSettingsPin(project.settings.settingsPin) ? { settingsPin: exportedSettingsPin(project.settings.settingsPin) } : {}),
    hardwareButtons: project.hardwareButtons,
    fonts: (project.fonts || []).map((font) => ({
      id: font.id,
      name: font.name,
      displayName: font.displayName,
      internalName: font.internalName,
      size: font.size,
      ascent: font.ascent,
      descent: font.descent,
    })),
    // Master screens (ProjectScreen.isMaster) never appear as their own
    // device screen - each screen that references one via masterScreenId
    // gets that master's objects AND its own hardware-button actions merged
    // in here instead (respecting the per-screen "Show master" toggle), so
    // the firmware never needs to know the master mechanism exists at all -
    // it only ever sees each screen's own already-resolved buttonActions,
    // exactly like it always has (see lib/hardware-button-actions.ts's
    // header comment for why a "none" action never reaches this object).
    screens: project.screens
      .filter((screen) => !screen.isMaster)
      .map((screen) => {
        const masterScreen = resolveMasterScreen(screen, project.screens)
        const masterObjects = masterScreen?.objects ?? []
        // Roles become the hex a device draws (lib/themes.ts); a device reads
        // colours, never roles.
        const theme = themeFor(screen, project.screens)
        const colorDepth = project.settings.colorDepth
        const buttonActions: Record<string, HardwareButtonAction> = {}
        for (const hwButton of project.hardwareButtons ?? []) {
          // A swipe resolved as own, neighbour, master (lib/screen-graph.ts).
          const action = exportedButtonAction(screen, masterScreen, hwButton.id, project.screens)
          if (action) buttonActions[hwButton.id] = action
        }
        const neighbours = neighboursOf(project.screens, screen.id)

        return {
          id: screen.id,
          name: screen.name,
          backgroundColor: resolveColor(resolveBackgroundColor(screen, masterScreen).color, theme, "light", colorDepth),
          // The dark variant beside it, at 24 bit only (docs/2026-09-25-
          // themes-export.md). A device that does not know the key shows
          // light, as it always has.
          backgroundColorDark:
            colorDepth === undefined || colorDepth === "24bit"
              ? resolveColor(resolveBackgroundColor(screen, masterScreen).color, theme, "dark", colorDepth)
              : undefined,
          // The pull tab's colour (§2.10): the theme's muted text mixed into
          // the background, and its dark variant beside it as above.
          pullTabColor: pullTabColor(
            resolveColor("textMuted", theme, "light", colorDepth),
            resolveColor(resolveBackgroundColor(screen, masterScreen).color, theme, "light", colorDepth),
            colorDepth,
          ),
          pullTabColorDark:
            colorDepth === undefined || colorDepth === "24bit"
              ? pullTabColor(
                  resolveColor("textMuted", theme, "dark", colorDepth),
                  resolveColor(resolveBackgroundColor(screen, masterScreen).color, theme, "dark", colorDepth),
                  colorDepth,
                )
              : undefined,
          // Only present when the target device declared needsPageIconsInSize
          // AND this screen has an icon set - absent otherwise (existing
          // firmware that's never seen this field just ignores it, same as
          // any other additive JSON field in this codebase).
          pageIconPath: pageIconPathMap.get(screen.id) || undefined,
          // Which navigator it shows, and whether it is out of the paging
          // (docs/2026-10-08-navigator.md). A device below 1.5 ignores both.
          navigatorId: navigatorOfScreen(screen),
          // A docked screen is out of the paging as a hidden one is, so a
          // board of today pages past it too (tasks/graph-model-plan.md).
          hidden: screen.hidden || !!screen.dock || undefined,
          // Its neighbours by edge, and for a docked one the edge the way back
          // lies at - the device draws the «←» the other way round.
          neighbours: Object.keys(neighbours).length > 0 ? neighbours : undefined,
          back: backOf(project.screens, screen.id),
          // The span its charts open with (docs/2026-10-16-charts.md); a
          // device without charts never sees it, as nothing sets it there.
          timeRange: screen.timeRange,
          buttonActions: Object.keys(buttonActions).length > 0 ? buttonActions : undefined,
          objects: mapObjectsDeep(
            // The navigator goes once, in navigators[] below; a screen says
            // which it shows (navigatorId).
            themedObjects(screen, masterObjects, theme, colorDepth).filter((o: any) => o.type !== "navigator"),
            (original) => deviceObject(original, screen.id),
          ),
        }
      }),
    exportedAt: new Date().toISOString(),
    exportColorDepth: exportOptions.colorDepth,
  }

  // Every colour in the device's copy, snapped to what its panel can show.
  //
  // The designer's renderers already pass each colour through
  // applyColorDepth() as they draw, so without this the preview and the
  // device disagree for any depth that quantizes: the preview shows the grey
  // the panel will show, and the device is handed the original green. Doing
  // it here rather than in the firmware means the rule exists once - the
  // device just parses whatever hex it was given, and there is no second
  // implementation to drift.
  //
  // By key name rather than by a hand-kept list of fields, because that list
  // is exactly the kind of thing that goes stale when an object type gains a
  // colour. A missed key would show up as a pixel difference, so the
  // conformance run is the backstop either way - but the rule that catches
  // them all is cheaper than the list that catches most.
  //
  // A no-op at 24bit, and idempotent at 1bit, where the firmware applies its
  // own threshold to a value that is already black or white.
  // Identical pictures once, every path to them pointing at that one
  // (lib/asset-dedup.ts): each file costs a board's filesystem time.
  const movedAssets = await dedupAssets(zip)
  zip.file(
    "project.json",
    withMovedAssets(JSON.stringify(quantizeColorsDeep(withPopupsApart(exportProject, project, project.settings.colorDepth), project.settings.colorDepth), null, 2), movedAssets),
  )

  // Embeds the full editable project (which itself embeds the DDF) as an
  // opaque blob, zip-in-zip - the other half of nested provenance: a
  // device that only ever gets baked bitmaps/object model above has
  // nothing editable to hand back if the original project file is lost.
  // Never unpacked here or on the device (ProjectInstaller's extraction
  // filter skips anything under _source/), read back whole only on an
  // explicit recovery request. Best-effort by design: if building this
  // fails for any reason, the deploy must still succeed - the device's
  // actual purpose (rendering) can't depend on its own backup succeeding.
  try {
    const editableProjectBytes = await (await buildEditableProjectZip(authored, { withoutDdf: options.deviceHoldsDdf })).arrayBuffer()
    zip.file("_source/project.zip", editableProjectBytes)
  } catch (error) {
    console.error("[v0] Failed to embed the editable project into the device export (deploy continues regardless):", error)
  }

  // JSZip defaults to STORE (no compression) when this isn't specified -
  // was never a deliberate choice here, just never set. DEFLATE shrinks
  // these zips dramatically (found live 2026-08-11: 568KB -> 78KB
  // re-zipping the same extracted content with real compression) - the raw
  // BMP/PGM asset data this bundles compresses very well. Matters beyond
  // just transfer time: the M5 Dial's deploy flow needs the old installed
  // project and the new download to both fit in LittleFS at once (never
  // touches /PROJECT until the download is verified), and that space is
  // tight - see DeployManager.cpp.
  //
  // Every device's firmware is required to handle a DEFLATE-compressed
  // project zip (device-contract.md §2.2) - this used to be gated behind a
  // per-device DEFLATE_SAFE_DEVICE_IDS allowlist while that wasn't true yet
  // for the e-paper reference firmware (a real crash/reboot loop,
  // device-contract.md §10, 2026-08-11), but that firmware got the fix and
  // was hardware-verified 2026-08-14, making the requirement universal - so
  // this always compresses now, no allowlist to maintain.
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } })
}
