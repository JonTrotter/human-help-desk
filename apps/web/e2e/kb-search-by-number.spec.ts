import { expect, test, type Page, type TestInfo } from "@playwright/test";

// SPEC-001 (CHG-081): a cited article number finds its article first, signed out, at both viewports.
// Only the first place is checked: other specs add and edit articles, and the rest of the order is in the API tests.

const results = (page: Page, q: string) =>
  page
    .getByRole("region", { name: new RegExp(`for “${q}”`) })
    .getByRole("listitem");

async function firstResultLinksToKb1(page: Page, q: string) {
  await expect(
    page.getByRole("heading", { level: 2, name: new RegExp(`for “${q}”`) }),
  ).toBeVisible();
  await expect(results(page, q).first().getByRole("link")).toHaveAttribute(
    "href",
    "/kb/KB0000001",
  );
}

test("AC-001-84 a number finds its article on /kb", async ({ page }) => {
  await page.goto("/kb");
  await page
    .getByRole("searchbox", { name: "Search the Knowledge Base" })
    .fill("KB0000001");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await firstResultLinksToKb1(page, "KB0000001");

  // Any letter case, loaded directly.
  await page.goto("/kb?q=kb0000001");
  await firstResultLinksToKb1(page, "kb0000001");
});

test("AC-001-84 a number finds its article in the search palette", async ({
  page,
}, info: TestInfo) => {
  await page.goto("/");
  const opener = page.getByRole("button", { name: "Search the help desk" });
  if (info.project.name === "desktop") {
    await opener.focus();
    await page.keyboard.press("Control+k");
  } else {
    await opener.click();
  }
  const palette = page.getByRole("dialog", { name: "Search" });
  const field = palette.getByRole("combobox");
  await expect(field).toBeFocused();
  await field.fill("KB0000001");
  const first = palette
    .getByRole("group", { name: "Knowledge Base" })
    .getByRole("option")
    .first();
  await expect(first).toContainText("Human will not boot before coffee");
  await first.click();
  await expect(page).toHaveURL(/\/kb\/KB0000001$/);
});
