import { test, expect, type Page } from "@playwright/test"
import { seedRoundFixtureDdf } from "./ddf-seed"
import { COMBINED_TEST_PROJECT, ROUND_FIXTURE_DEVICE_ID, chooseDevice, createScreen, loadProject, saveProjectAs, waitForDeviceGate } from "./helpers"

// The Projects panel and its list (docs/2026-09-23-explicit-save.md,
// "Project list", "Projects panel"): open, rename in place, delete - flat,
// like an explorer without folders.

function uniqueName(testInfo: { testId: string }, label: string): string {
  return `e2e list ${label} ${testInfo.testId.slice(0, 8)} ${Math.random().toString(36).slice(2, 8)}`
}

const list = (page: Page) => page.getByRole("list", { name: "Projects" })
const entry = (page: Page, name: string) => page.locator(`[data-project-name="${name}"]`)
const title = (page: Page) => page.getByTestId("project-title")

// A second project on the server, made from the one open in the page - as if
// saved in another browser.
async function copyOnServer(page: Page, from: string, to: string, screenName: string) {
  const source = (await (await page.request.get(`/api/projects/${encodeURIComponent(from)}`)).json()).project
  const project = { ...source, screens: source.screens.map((s: { name: string }, i: number) => (i === 0 ? { ...s, name: screenName } : s)) }
  expect((await page.request.post("/api/projects", { data: { name: to, project } })).ok()).toBe(true)
}

async function openMenu(page: Page, name: string) {
  await entry(page, name).hover()
  await page.getByRole("button", { name: `Actions for ${name}` }).click()
}

test.describe("Projects panel", () => {
  test("lists what is on the server; clicking one opens its newest version, highlighted", async ({ page }, testInfo) => {
    const mine = uniqueName(testInfo, "mine")
    const other = uniqueName(testInfo, "other")
    await loadProject(page, COMBINED_TEST_PROJECT)
    await saveProjectAs(page, mine)
    await copyOnServer(page, mine, other, "From elsewhere")

    // Saved elsewhere meanwhile: shows up once the list reloads (a save here).
    await page.keyboard.press("ControlOrMeta+s")
    await expect(entry(page, other)).toBeVisible()
    await expect(entry(page, mine)).toHaveAttribute("aria-current", "true")

    await entry(page, other).click()
    await expect(title(page)).toHaveText(other)
    await expect(entry(page, other)).toHaveAttribute("aria-current", "true")
    await expect(page.getByText("From elsewhere", { exact: true }).first()).toBeVisible()

    for (const name of [mine, other]) await page.request.delete(`/api/projects/${encodeURIComponent(name)}`)
  })

  test("with unsaved changes, opening another asks first", async ({ page }, testInfo) => {
    const mine = uniqueName(testInfo, "mine")
    const other = uniqueName(testInfo, "other")
    await loadProject(page, COMBINED_TEST_PROJECT)
    await saveProjectAs(page, mine)
    await copyOnServer(page, mine, other, "Other")
    await page.keyboard.press("ControlOrMeta+s")
    await createScreen(page, "Unsaved", false)

    await entry(page, other).click()
    await expect(page.getByRole("heading", { name: `Save changes to "${mine}"?` })).toBeVisible()
    await page.getByRole("button", { name: "Cancel", exact: true }).click()
    await expect(title(page)).toHaveText(`• ${mine}`)

    await entry(page, other).click()
    await page.getByRole("button", { name: "Don't Save" }).click()
    await expect(title(page)).toHaveText(other)

    for (const name of [mine, other]) await page.request.delete(`/api/projects/${encodeURIComponent(name)}`)
  })

  test("Rename, from the menu or with F2, renames in place and refuses a taken or invalid name", async ({ page }, testInfo) => {
    const mine = uniqueName(testInfo, "mine")
    const other = uniqueName(testInfo, "other")
    const renamed = uniqueName(testInfo, "renamed")
    await loadProject(page, COMBINED_TEST_PROJECT)
    await saveProjectAs(page, mine)
    await copyOnServer(page, mine, other, "Other")
    await page.keyboard.press("ControlOrMeta+s")
    await createScreen(page, "Unsaved", false)

    await openMenu(page, mine)
    await page.getByRole("menuitem", { name: "Rename" }).click()
    const field = page.getByRole("textbox", { name: "New name" })
    await expect(field).toBeFocused()

    await field.fill("Van Knob.")
    await expect(list(page).getByRole("alert")).toHaveText("A name cannot end with a dot.")
    await field.fill(other.toUpperCase())
    await expect(list(page).getByRole("alert")).toHaveText(`"${other.toUpperCase()}" already exists.`)
    await field.press("Enter")
    await expect(field).toBeVisible()

    await field.fill(renamed)
    await field.press("Enter")
    // Generous: the list reloads after the rename, and under a full parallel
    // run a listing took up to 3 s (2026-09-24).
    await expect(entry(page, renamed)).toBeVisible({ timeout: 20_000 })
    await expect(entry(page, mine)).toHaveCount(0)
    // The open project took the new name; its unsaved change stayed unsaved.
    await expect(title(page)).toHaveText(`• ${renamed}`)
    expect((await page.request.get(`/api/projects/${encodeURIComponent(mine)}`)).status()).toBe(404)

    // F2 on a focused entry, Escape to leave it as it was.
    await entry(page, other).focus()
    await page.keyboard.press("F2")
    await expect(field).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(entry(page, other)).toBeVisible()

    for (const name of [renamed, other]) await page.request.delete(`/api/projects/${encodeURIComponent(name)}`)
  })

  // Asks first, with the backup ticked (decided 2026-09-25): deleting takes
  // every version and nothing brings it back.
  test("Delete asks, downloads a backup by default, and then removes the project", async ({ page }, testInfo) => {
    const mine = uniqueName(testInfo, "mine")
    const other = uniqueName(testInfo, "other")
    const third = uniqueName(testInfo, "third")
    await loadProject(page, COMBINED_TEST_PROJECT)
    await saveProjectAs(page, mine)
    await copyOnServer(page, mine, other, "Other")
    await copyOnServer(page, mine, third, "Third")
    await page.keyboard.press("ControlOrMeta+s")
    await expect(entry(page, other)).toBeVisible()

    const heading = page.getByRole("heading", { name: `Delete "${other}"?` })
    const backup = page.getByRole("checkbox", { name: "Download latest version as a backup" })

    // Cancel: nothing happens.
    await openMenu(page, other)
    await page.getByRole("menuitem", { name: "Delete" }).click()
    await expect(heading).toBeVisible()
    await expect(page.getByText("The project and all 1 version are deleted. This cannot be undone.")).toBeVisible()
    await expect(backup).toBeChecked()
    await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeFocused()
    await page.getByRole("button", { name: "Cancel", exact: true }).click()
    await expect(heading).toHaveCount(0)
    expect((await page.request.get(`/api/projects/${encodeURIComponent(other)}`)).ok()).toBe(true)

    // Delete with the backup: the project file comes down, then it is gone.
    await openMenu(page, other)
    await page.getByRole("menuitem", { name: "Delete" }).click()
    const download = page.waitForEvent("download")
    await page.getByRole("button", { name: "Delete", exact: true }).click()
    expect((await download).suggestedFilename()).toMatch(/_project\.zip$/)
    await expect(entry(page, other)).toHaveCount(0, { timeout: 20_000 })
    expect((await page.request.get(`/api/projects/${encodeURIComponent(other)}`)).status()).toBe(404)

    // Unticked: no download.
    const downloads: string[] = []
    page.on("download", (d) => downloads.push(d.suggestedFilename()))
    await openMenu(page, third)
    await page.getByRole("menuitem", { name: "Delete" }).click()
    await backup.uncheck()
    await page.getByRole("button", { name: "Delete", exact: true }).click()
    await expect(entry(page, third)).toHaveCount(0, { timeout: 20_000 })
    expect(downloads).toEqual([])

    await page.request.delete(`/api/projects/${encodeURIComponent(mine)}`)
  })

  test("the Delete key does nothing in the list, and the open project cannot be deleted", async ({ page }, testInfo) => {
    const mine = uniqueName(testInfo, "mine")
    const other = uniqueName(testInfo, "other")
    await loadProject(page, COMBINED_TEST_PROJECT)
    await saveProjectAs(page, mine)
    await copyOnServer(page, mine, other, "Other")
    await page.keyboard.press("ControlOrMeta+s")
    await expect(entry(page, other)).toBeVisible()

    // The Delete key on a focused entry: nothing.
    await entry(page, other).focus()
    await page.keyboard.press("Delete")
    await page.waitForTimeout(500)
    await expect(entry(page, other)).toBeVisible()
    expect((await page.request.get(`/api/projects/${encodeURIComponent(other)}`)).ok()).toBe(true)

    // The open project: an error, no dialog, nothing deleted.
    await openMenu(page, mine)
    await page.getByRole("menuitem", { name: "Delete" }).click()
    await expect(page.getByText(`"${mine}" is open. Open another project to delete it.`, { exact: true })).toBeVisible()
    await expect(page.getByRole("heading", { name: /^Delete "/ })).toHaveCount(0)
    expect((await page.request.get(`/api/projects/${encodeURIComponent(mine)}`)).ok()).toBe(true)

    for (const name of [mine, other]) await page.request.delete(`/api/projects/${encodeURIComponent(name)}`)
  })

  test("the start page shows the same list, and opens from it", async ({ page }, testInfo) => {
    const name = uniqueName(testInfo, "start")
    await loadProject(page, COMBINED_TEST_PROJECT)
    await saveProjectAs(page, name)

    await page.goto("/")
    await expect(page.getByRole("heading", { name: "Welcome to Schaltli" })).toBeVisible()
    await entry(page, name).click()
    await expect(title(page)).toHaveText(name)
    await page.request.delete(`/api/projects/${encodeURIComponent(name)}`)
  })

  // A large project over the van's router on a weak link: the response was
  // 200 and its body broke off (2026-10-19). The click used to do nothing.
  test("a project whose download breaks off says so instead of doing nothing", async ({ page }, testInfo) => {
    const name = uniqueName(testInfo, "cut")
    await loadProject(page, COMBINED_TEST_PROJECT)
    await saveProjectAs(page, name)

    await page.goto("/")
    await expect(page.getByRole("heading", { name: "Welcome to Schaltli" })).toBeVisible()
    await page.route(`**/api/projects/${encodeURIComponent(name)}`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: `{"name":"${name}","project":{"scr` }),
    )
    await entry(page, name).click()
    await expect(page.getByText(`"${name}" could not be loaded: the connection broke off. Try again.`).first()).toBeVisible()
    await expect(page.getByRole("heading", { name: "Welcome to Schaltli" })).toBeVisible()

    await page.unroute(`**/api/projects/${encodeURIComponent(name)}`)
    await entry(page, name).click()
    await expect(title(page)).toHaveText(name)
    await page.request.delete(`/api/projects/${encodeURIComponent(name)}`)
  })

  // gzip halves a project with fonts and images; Next leaves route handlers
  // uncompressed, so the route does it (app/api/projects/store-response.ts).
  test("a project comes gzipped to a browser that takes it, plain otherwise", async ({ page }, testInfo) => {
    const name = uniqueName(testInfo, "gzip")
    await loadProject(page, COMBINED_TEST_PROJECT)
    await saveProjectAs(page, name)
    const url = `/api/projects/${encodeURIComponent(name)}`

    const gzipped = await page.request.get(url, { headers: { "Accept-Encoding": "gzip" } })
    expect(gzipped.headers()["content-encoding"]).toBe("gzip")
    expect((await gzipped.json()).name).toBe(name)
    const versionId = (await gzipped.json()).versionId
    const version = await page.request.get(`${url}/versions/${encodeURIComponent(versionId)}`, {
      headers: { "Accept-Encoding": "gzip" },
    })
    expect(version.headers()["content-encoding"]).toBe("gzip")
    expect((await version.json()).project.screens.length).toBeGreaterThan(0)

    const plain = await page.request.get(url, { headers: { "Accept-Encoding": "identity" } })
    expect(plain.headers()["content-encoding"]).toBeUndefined()
    expect((await plain.json()).name).toBe(name)
    await page.request.delete(url)
  })

  test("collapses to a strip, and stays collapsed after a reload", async ({ page }) => {
    await loadProject(page, COMBINED_TEST_PROJECT)
    await page.getByRole("button", { name: "Hide projects" }).click()
    await expect(page.getByRole("complementary", { name: "Projects panel" })).toHaveCount(0)

    await loadProject(page, COMBINED_TEST_PROJECT)
    await expect(page.getByRole("button", { name: "Show projects" })).toBeVisible()
    await page.getByRole("button", { name: "Show projects" }).click()
    await expect(page.getByRole("complementary", { name: "Projects panel" })).toBeVisible()
  })
})

// The open project's address, /projects/<name> (docs/2026-09-23-explicit-save.md,
// "Address"): bookmarkable, reloadable, kept in step without navigating.
test.describe("Project address", () => {
  const path = (name: string) => `/projects/${encodeURIComponent(name)}`
  const pathOf = (page: Page) => decodeURIComponent(new URL(page.url()).pathname)

  test("follows the first save and a rename, and a reload reopens the project", async ({ page }, testInfo) => {
    // A "%" and an umlaut: the address has to survive encoding both ways.
    const name = `${uniqueName(testInfo, "100% Küche")}`
    const renamed = `${uniqueName(testInfo, "renamed")}`
    await loadProject(page, COMBINED_TEST_PROJECT)
    expect(pathOf(page)).toBe("/")

    await saveProjectAs(page, name)
    await expect.poll(() => pathOf(page)).toBe(`/projects/${name}`)

    await page.reload()
    await expect(title(page)).toHaveText(name, { timeout: 20_000 })
    await expect(entry(page, name)).toHaveAttribute("aria-current", "true")

    await openMenu(page, name)
    await page.getByRole("menuitem", { name: "Rename" }).click()
    await page.getByRole("textbox", { name: "New name" }).fill(renamed)
    await page.getByRole("textbox", { name: "New name" }).press("Enter")
    await expect(title(page)).toHaveText(renamed)
    await expect.poll(() => pathOf(page)).toBe(`/projects/${renamed}`)

    await page.request.delete(`/api/projects/${encodeURIComponent(renamed)}`)
  })

  test("opens a project by its address in another case", async ({ page }, testInfo) => {
    const name = uniqueName(testInfo, "Case")
    await loadProject(page, COMBINED_TEST_PROJECT)
    await saveProjectAs(page, name)

    await page.goto(path(name.toUpperCase()))
    await expect(title(page)).toHaveText(name, { timeout: 20_000 })
    // The address takes the project's own spelling.
    await expect.poll(() => pathOf(page)).toBe(`/projects/${name}`)
    await page.request.delete(`/api/projects/${encodeURIComponent(name)}`)
  })

  test("an address naming no project shows the start page and says so", async ({ page }, testInfo) => {
    const missing = uniqueName(testInfo, "never saved")
    await page.goto(path(missing))
    await expect(page.getByRole("heading", { name: "Welcome to Schaltli" })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(`No project "${missing}"`)).toBeVisible()
    await expect.poll(() => pathOf(page)).toBe("/")
  })

  test("an address's project comes over the wire once; a broken download is not «No project»", async ({ page }, testInfo) => {
    const name = uniqueName(testInfo, "once")
    await loadProject(page, COMBINED_TEST_PROJECT)
    await saveProjectAs(page, name)
    const api = `/api/projects/${encodeURIComponent(name)}`

    const reads: string[] = []
    page.on("request", (r) => {
      if (r.method() === "GET" && new URL(r.url()).pathname === api) reads.push(r.url())
    })
    await page.goto(path(name))
    await expect(title(page)).toHaveText(name, { timeout: 20_000 })
    expect(reads).toHaveLength(1)

    await page.route(`**${api}`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: `{"name":"${name}","pro` }),
    )
    await page.goto(path(name))
    await expect(page.getByRole("heading", { name: "Welcome to Schaltli" })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(`"${name}" could not be loaded: the connection broke off. Try again.`)).toBeVisible()
    await expect(page.getByText(`No project "${name}"`)).toHaveCount(0)

    await page.unroute(`**${api}`)
    await page.request.delete(api)
  })
})

test.describe("Projects panel when the list cannot be loaded", () => {
  // Never an empty list: during an update the progress page answers 503 on
  // the designer's port, and an empty list read as if every project were gone
  // (the user, 2026-12-05).
  test("during an update it says so and looks again by itself; otherwise it says why", async ({ page }) => {
    let answer: "updating" | "broken" | "through" = "updating"
    await page.route(/\/api\/projects$/, (route) => {
      if (route.request().method() !== "GET" || answer === "through") return route.fallback()
      if (answer === "updating") return route.fulfill({ status: 503, headers: { "Retry-After": "30" }, body: "Schaltli is being updated - try again shortly.\n" })
      return route.fulfill({ status: 500, body: "boom" })
    })
    await page.goto("/")
    const alert = page.getByRole("alert").filter({ hasText: "Schaltli is being updated" })
    await expect(alert).toHaveText(/Your projects are back when it is done\./)
    await expect(page.getByText("No projects saved yet.")).toHaveCount(0)

    // The update is over: the list comes back without a click.
    answer = "through"
    await expect(list(page).or(page.getByText("No projects saved yet."))).toBeVisible({ timeout: 15_000 })
    await expect(alert).toHaveCount(0)

    answer = "broken"
    await page.reload()
    await expect(page.getByRole("alert").filter({ hasText: "The projects could not be loaded (HTTP 500)." })).toBeVisible()
    answer = "through"
    await page.getByRole("button", { name: "Try again" }).click()
    await expect(list(page).or(page.getByText("No projects saved yet."))).toBeVisible()
  })
})

test.describe("Save and New Project when the names cannot be loaded", () => {
  // Without the names already taken, a save would replace one without asking:
  // both dialogs wait for them, say why they are missing and try again.
  const failing = async (page: Page) => {
    const state = { fail: true }
    await page.route(/\/api\/projects$/, (route) =>
      route.request().method() === "GET" && state.fail ? route.fulfill({ status: 503, body: "Schaltli is being updated - try again shortly.\n" }) : route.fallback(),
    )
    return state
  }

  test("Save As says why, does not save, and offers to try again", async ({ page }) => {
    await loadProject(page, COMBINED_TEST_PROJECT)
    const state = await failing(page)
    await page.keyboard.press("ControlOrMeta+s")
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByRole("alert").filter({ hasText: "projects" })).toHaveText(/Schaltli is being updated\./)
    await expect(dialog.getByText("No projects saved yet.")).toHaveCount(0)
    await page.locator("#save-project-name").fill("e2e names missing")
    await expect(dialog.getByRole("button", { name: "Save", exact: true })).toBeDisabled()

    state.fail = false
    await dialog.getByRole("button", { name: "Try again" }).click()
    await expect(dialog.getByRole("alert").filter({ hasText: "projects" })).toHaveCount(0)
    await expect(dialog.getByRole("button", { name: "Save", exact: true })).toBeEnabled()
  })

  test("New Project says why, does not create, and offers to try again", async ({ page }) => {
    test.skip(!(await seedRoundFixtureDdf()), "schaltli-firmware not checked out alongside this repo")
    await page.goto("/")
    await waitForDeviceGate(page)
    await chooseDevice(page, ROUND_FIXTURE_DEVICE_ID, "auto-discovered")
    const state = await failing(page)
    await page.getByRole("button", { name: "Next", exact: true }).click()
    await page.locator("#new-project-name").fill("e2e names missing")
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByRole("alert").filter({ hasText: "projects" })).toHaveText(/Schaltli is being updated\./)
    await expect(dialog.getByRole("button", { name: "Create Project", exact: true })).toBeDisabled()

    state.fail = false
    await dialog.getByRole("button", { name: "Try again" }).click()
    await expect(dialog.getByRole("alert").filter({ hasText: "projects" })).toHaveCount(0)
    await expect(dialog.getByRole("button", { name: "Create Project", exact: true })).toBeEnabled()
  })
})
