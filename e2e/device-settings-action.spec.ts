import { test, expect, type Page } from "@playwright/test"
import JSZip from "jszip"
import fs from "fs"
import os from "os"
import path from "path"
import { COMBINED_TEST_PROJECT, loadProject, clickButton0, objectTreeRow } from "./helpers"
import { seedRoundFixtureDdf } from "./ddf-seed"
import { migrateProject } from "../lib/object-types"
import { migrateSetupModeAction, OPEN_DEVICE_SETTINGS } from "../lib/device-settings"

// «Enter setup mode» became «Open device settings» (docs/2026-11-18-device-
// settings.md, task D1): the action opens the device's own settings screen
// instead of its access point. A project saved with the old id
// `goto-setup-mode` gets the new one on open, wherever an action sits, and
// the export carries only the new id.

const SWITCH_TEST_PROJECT = path.join(__dirname, "..", "test-projects", "switch-test-project.zip")
const BUTTON = { x: 100, y: 100, width: 40, height: 20 }

const optionsOf = (page: Page, id: string) =>
  page.locator(`#${id} option`).evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).label))

async function downloadProjectJson(page: Page): Promise<any> {
  await page.getByRole("button", { name: "File" }).click()
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "Download Project" }).click(),
  ])
  const stream = await download.createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  const zip = await JSZip.loadAsync(Buffer.concat(chunks))
  await page.keyboard.press("Escape")
  return JSON.parse(await zip.file("project.json")!.async("string"))
}

// The round fixture's project with one software button and one screen
// button action, both saved with the old id.
async function projectWithOldAction(): Promise<string> {
  const zip = await JSZip.loadAsync(fs.readFileSync(SWITCH_TEST_PROJECT))
  const project = JSON.parse(await zip.file("project.json")!.async("string"))
  project.settings.supportsSoftwareButtons = true
  project.screens = [
    {
      id: "main-a",
      name: "Main A",
      buttonActions: { "button-0": { type: "goto-setup-mode" } },
      objects: [
        {
          id: "setup",
          type: "button",
          ...BUTTON,
          zIndex: 1,
          properties: { text: "Setup", iconAssetId: null, buttonStyle: "tonal", buttonColor: "#6750A4", action: { type: "goto-setup-mode" } },
        },
      ],
    },
  ]
  zip.file("project.json", JSON.stringify(project))
  const out = path.join(os.tmpdir(), `device-settings-action-${Date.now()}-${Math.floor(Math.random() * 1e6)}.zip`)
  fs.writeFileSync(out, await zip.generateAsync({ type: "nodebuffer" }))
  return out
}

test.describe("Open device settings: the old id mapped (pure)", () => {
  test("every place an action sits gets the new id, and a second pass changes nothing", () => {
    const project = {
      settings: { defaultButtonActions: { "button-1": { type: "goto-setup-mode" } } },
      screens: [
        {
          id: "s",
          buttonActions: { "button-0": { type: "goto-setup-mode" }, "button-2": { type: "next-screen" } },
          objects: [
            { id: "b", type: "button", properties: { action: { type: "goto-setup-mode" } } },
            { id: "c", type: "card", properties: {}, children: [{ id: "d", type: "button", properties: { action: { type: "goto-setup-mode" } } }] },
          ],
        },
      ],
    }
    expect(migrateSetupModeAction(project)).toBe(true)
    expect(project.settings.defaultButtonActions["button-1"].type).toBe(OPEN_DEVICE_SETTINGS)
    expect(project.screens[0].buttonActions["button-0"].type).toBe(OPEN_DEVICE_SETTINGS)
    expect(project.screens[0].buttonActions["button-2"].type).toBe("next-screen")
    expect(project.screens[0].objects[0].properties.action!.type).toBe(OPEN_DEVICE_SETTINGS)
    expect((project.screens[0].objects[1] as any).children[0].properties.action.type).toBe(OPEN_DEVICE_SETTINGS)
    // Object types are left alone: only the old action id is renamed.
    expect(project.screens[0].objects[0].type).toBe("button")
    expect(migrateSetupModeAction(project)).toBe(false)
  })

  test("migrateProject does it on open", () => {
    const project = { settings: {}, screens: [{ id: "s", buttonActions: { "button-0": { type: "goto-setup-mode" } }, objects: [] }] }
    migrateProject(project as any)
    expect(project.screens[0].buttonActions["button-0"].type).toBe(OPEN_DEVICE_SETTINGS)
  })
})

test.describe("Open device settings: in the panels and the export", () => {
  test.beforeEach(async () => {
    test.skip(!(await seedRoundFixtureDdf()), "schaltli-firmware not checked out alongside this repo")
  })

  test("a project saved with «Enter setup mode» opens and exports «Open device settings»", async ({ page }) => {
    await loadProject(page, await projectWithOldAction())
    await objectTreeRow(page, "setup").click()
    const does = await optionsOf(page, "actionType")
    expect(does).toContain("Open device settings")
    expect(does).not.toContain("Enter setup mode")
    await expect(page.locator("#actionType")).toHaveValue("open-device-settings")

    const project = await downloadProjectJson(page)
    const screen = project.screens.find((s: any) => s.id === "main-a")
    expect(screen.objects.find((o: any) => o.id === "setup").properties.action).toEqual({ type: "open-device-settings" })
    expect(screen.buttonActions["button-0"]).toEqual({ type: "open-device-settings" })
    expect(JSON.stringify(project)).not.toContain("goto-setup-mode")
  })
})

test("a hardware button offers «Open device settings», not «Enter setup mode»", async ({ page }) => {
  await loadProject(page, COMBINED_TEST_PROJECT)
  await clickButton0(page)
  const does = await optionsOf(page, "button-10-actionType")
  expect(does).toContain("Open device settings")
  expect(does).not.toContain("Enter setup mode")
  await page.locator("#button-10-actionType").selectOption({ label: "Open device settings" })
  const project = await downloadProjectJson(page)
  expect(JSON.stringify(project)).toContain('"open-device-settings"')
})
