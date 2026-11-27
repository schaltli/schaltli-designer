import { test, expect, type Page } from "@playwright/test"
import JSZip from "jszip"
import { COMBINED_TEST_PROJECT, loadProject } from "./helpers"
import { exportedSettingsPin, settingsPinProblem } from "../lib/device-settings"
import { templateFromProject } from "../lib/templates"

// «Settings PIN» in the project's properties (docs/2026-11-18-device-
// settings.md decision 8, task D2): 4 to 6 digits, empty for none. It goes
// to the device as `settingsPin` at the root of project.json (device
// contract §2.16) and never into a template.

async function downloadZipProjectJson(page: Page, menuItemName: string): Promise<any> {
  await page.getByRole("button", { name: "File" }).click()
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: menuItemName }).click(),
  ])
  const stream = await download.createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  const zip = await JSZip.loadAsync(Buffer.concat(chunks))
  await page.keyboard.press("Escape")
  return JSON.parse(await zip.file("project.json")!.async("string"))
}

async function openProperties(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Settings", exact: true }).click()
  await expect(page.getByRole("dialog")).toContainText("Project Settings")
  await expect(page.locator("#settings-pin")).toBeVisible()
}

test.describe("Settings PIN (pure)", () => {
  test("empty or 4 to 6 digits; anything else is refused", () => {
    for (const ok of ["", "1234", "12345", "123456", "0000"]) expect(settingsPinProblem(ok)).toBeNull()
    for (const bad of ["1", "123", "1234567", "12a4", " 1234"]) expect(settingsPinProblem(bad)).not.toBeNull()
    expect(exportedSettingsPin("1234")).toBe("1234")
    expect(exportedSettingsPin("")).toBeUndefined()
    expect(exportedSettingsPin("12")).toBeUndefined()
    expect(exportedSettingsPin(undefined)).toBeUndefined()
  })

  test("a template leaves the PIN out and keeps the other settings", () => {
    const template = templateFromProject("T", {
      screens: [],
      topics: [],
      assets: [],
      nextId: 1,
      settings: { deviceId: "d", settingsPin: "4711", decimalSeparator: "," },
    })
    expect(template.settings.settingsPin).toBeUndefined()
    expect(template.settings.decimalSeparator).toBe(",")
  })
})

test("the PIN is typed as digits, checked, and goes to the device", async ({ page }) => {
  await loadProject(page, COMBINED_TEST_PROJECT)
  await openProperties(page)
  const pin = page.locator("#settings-pin")
  await expect(pin).toHaveAttribute("type", "password")

  // Letters never get in; three digits are not yet a PIN.
  await pin.fill("12ab3")
  await expect(pin).toHaveValue("123")
  await expect(page.locator("#settings-pin-hint")).toHaveText("4 to 6 digits, or empty for none")
  await pin.fill("1234567")
  await expect(pin).toHaveValue("123456")
  await pin.fill("4711")
  await expect(page.locator("#settings-pin-hint")).toContainText("Asked on the device")

  // The eye shows it.
  await page.getByRole("button", { name: "Show PIN" }).click()
  await expect(pin).toHaveAttribute("type", "text")
  await page.keyboard.press("Escape")

  expect((await downloadZipProjectJson(page, "Export Project")).settingsPin).toBe("4711")
  expect((await downloadZipProjectJson(page, "Download Project")).settings.settingsPin).toBe("4711")

  // Emptied: no PIN on the device.
  await openProperties(page)
  await page.locator("#settings-pin").fill("")
  await page.keyboard.press("Escape")
  expect((await downloadZipProjectJson(page, "Export Project")).settingsPin).toBeUndefined()
})
