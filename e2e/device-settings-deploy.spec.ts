import { test, expect, type Page } from "@playwright/test"
import JSZip from "jszip"
import { readFile, writeFile } from "node:fs/promises"
import { COMBINED_TEST_PROJECT, loadProject } from "./helpers"
import {
  DEVICE_SETTINGS_FEATURE,
  deviceSettingsFeature,
  deviceSettingsUnknownNote,
  noSettingsButtonNote,
  projectOpensDeviceSettings,
} from "../lib/device-settings"

// Deploy and the device's own settings (docs/2026-11-18-device-settings.md
// decision 7 and edge cases, task D3): a project with no button for them is
// warned that only the hold reaches them; a device whose firmware has no
// settings screen yet is named. Neither is refused.

const button = (action: Record<string, unknown>) => ({ id: "b", type: "button", properties: { action } })

test.describe("Device settings at deploy (pure)", () => {
  test("a button, a key, a swipe, a master's key or the old id all count as a settings button", () => {
    expect(projectOpensDeviceSettings({ screens: [{ objects: [button({ type: "open-device-settings" })] }] })).toBe(true)
    expect(projectOpensDeviceSettings({ screens: [{ objects: [], buttonActions: { "swipe-up": { type: "open-device-settings" } } }] })).toBe(true)
    expect(projectOpensDeviceSettings({ screens: [{ isMaster: true, objects: [], buttonActions: { "button-0": { type: "open-device-settings" } } }] })).toBe(true)
    expect(projectOpensDeviceSettings({ screens: [{ objects: [{ id: "c", type: "card", children: [button({ type: "goto-setup-mode" })] }] }] })).toBe(true)
    expect(projectOpensDeviceSettings({ screens: [{ objects: [button({ type: "next-screen" })] }] })).toBe(false)
  })

  test("the feature names what the project asks of the settings", () => {
    expect(deviceSettingsFeature({ screens: [] })).toBeNull()
    expect(deviceSettingsFeature({ screens: [], settings: { settingsPin: "12" } })).toBeNull()
    expect(deviceSettingsFeature({ screens: [], settings: { settingsPin: "1234" } })).toEqual({
      feature: DEVICE_SETTINGS_FEATURE,
      label: "the settings PIN",
    })
    expect(deviceSettingsFeature({ screens: [{ objects: [button({ type: "open-device-settings" })] }], settings: { settingsPin: "1234" } })!.label).toBe(
      "the settings button and the settings PIN",
    )
  })

  test("the warning without a button names no device's gesture", () => {
    const note = "No settings button - the device opens its settings only through its setup hold."
    expect(noSettingsButtonNote({ screens: [] })).toBe(note)
    // The same for every device: the designer knows nothing of their holds.
    expect(noSettingsButtonNote({ screens: [], settings: { deviceId: "m5stack-papers3" } } as any)).toBe(note)
    expect(noSettingsButtonNote({ screens: [{ objects: [button({ type: "open-device-settings" })] }] })).toBeNull()
  })

  test("a device without the feature is named, one with it or unknown is not", () => {
    const project = { screens: [{ objects: [button({ type: "open-device-settings" })] }] }
    expect(deviceSettingsUnknownNote(project, "Van 4.3B", ["guard"])).toBe(
      '"Van 4.3B" has no device settings screen yet: the settings button will do nothing there. Update its firmware or app to get them.',
    )
    expect(deviceSettingsUnknownNote(project, "Van 4.3B", [DEVICE_SETTINGS_FEATURE])).toBeNull()
    expect(deviceSettingsUnknownNote(project, "Van 4.3B", null)).toBeNull()
    expect(deviceSettingsUnknownNote({ screens: [] }, "Van 4.3B", ["guard"])).toBeNull()
  })
})

async function openDeploy(page: Page): Promise<void> {
  await page.getByRole("button", { name: "File" }).click()
  await page.getByRole("menuitem", { name: "Deploy to Device" }).click()
}

test("the Deploy dialog warns of a project without a settings button, and not of one with it", async ({ page }, testInfo) => {
  await loadProject(page, COMBINED_TEST_PROJECT)
  await openDeploy(page)
  await expect(page.getByTestId("no-settings-button")).toHaveText("No settings button - the device opens its settings only through its setup hold.")

  const zip = await JSZip.loadAsync(await readFile(COMBINED_TEST_PROJECT))
  const project = JSON.parse(await zip.file("project.json")!.async("string"))
  project.screens[0].buttonActions = { ...(project.screens[0].buttonActions ?? {}), "button-0": { type: "open-device-settings" } }
  zip.file("project.json", JSON.stringify(project, null, 2))
  const file = testInfo.outputPath("with-settings-button.zip")
  await writeFile(file, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }))
  await loadProject(page, file)
  await openDeploy(page)
  await expect(page.getByRole("dialog")).toContainText("Deploy to Device")
  await expect(page.getByTestId("no-settings-button")).toHaveCount(0)
})
