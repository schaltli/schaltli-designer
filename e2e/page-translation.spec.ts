import { test, expect, type Page } from "@playwright/test"
import { COMBINED_TEST_PROJECT, devicePoint, getMainCanvas, loadProject, placingFreely } from "./helpers"

// A browser translating the designer (forum 2026-12-09, Michl): Chrome swaps
// every text node on the page for <font> elements of its own, behind React's
// back. React then removes or inserts next to nodes that are no longer where
// it left them, the DOM throws, and the designer fell over at the first
// object dropped on the screen. Two things against it: the page asks not to
// be translated (translate="no", <meta name="google" content="notranslate">),
// and public/translate-guard.js lets React's removeChild/insertBefore pass
// when a translator has moved the node - for tools that translate anyway.

/** What Chrome's translation does to the page: each text node becomes
 *  <font><font>text</font></font>, and so does every text node added later. */
async function translateLikeChrome(page: Page) {
  await page.evaluate(() => {
    const wrap = (root: Node) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) =>
          n.nodeValue && n.nodeValue.trim() && !(n.parentElement && /^(SCRIPT|STYLE|FONT)$/.test(n.parentElement.tagName))
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_REJECT,
      })
      const texts: Text[] = []
      while (walker.nextNode()) texts.push(walker.currentNode as Text)
      for (const t of texts) {
        const outer = document.createElement("font")
        outer.style.verticalAlign = "inherit"
        const inner = document.createElement("font")
        inner.style.verticalAlign = "inherit"
        inner.textContent = t.nodeValue
        outer.appendChild(inner)
        t.parentNode!.replaceChild(outer, t)
      }
    }
    wrap(document.body)
    new MutationObserver((records) => {
      for (const r of records) r.addedNodes.forEach((n) => n.isConnected && wrap(n))
    }).observe(document.body, { childList: true, subtree: true })
  })
}

test.describe("a translated page", () => {
  test("the page asks not to be translated", async ({ page }) => {
    await page.goto("/")
    await expect(page.locator("html")).toHaveAttribute("translate", "no")
    await expect(page.locator('meta[name="google"]')).toHaveAttribute("content", "notranslate")
  })

  test("translated anyway, an object still goes onto the screen", async ({ page }) => {
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    await loadProject(page, COMBINED_TEST_PROJECT)
    await translateLikeChrome(page)

    // A Text drawn, as Michl did, then a second one by click-and-click.
    for (const y of [180, 230]) {
      await page.getByRole("button", { name: "Text", exact: true }).first().click()
      const { box } = await getMainCanvas(page)
      const from = devicePoint(box, 20, y)
      const to = devicePoint(box, 220, y + 24)
      await page.mouse.move(from.x, from.y)
      await page.mouse.down()
      await placingFreely(page, async () => {
        await page.mouse.move(to.x, to.y, { steps: 5 })
        await page.mouse.up()
      })
      await expect(page.locator("#text")).toBeFocused()
      await page.keyboard.type("Hallo")
      await page.keyboard.press("Escape")
    }
    // Selecting, deselecting and undoing re-render the panels the most.
    await page.keyboard.press("Control+z")
    const { box } = await getMainCanvas(page)
    await page.mouse.click(box.x + 3, box.y + 3)

    expect(errors.filter((m) => /removeChild|insertBefore|not a child/i.test(m))).toEqual([])
    await expect(page.getByRole("button", { name: /File/ })).toBeVisible()
    await expect(page.locator("canvas").first()).toBeVisible()
  })
})
