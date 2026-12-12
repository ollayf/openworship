import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

const KJV = "For God so loved the world, that he gave his only begotten Son";
const NKJV = "For God so loved the world that He gave His only begotten Son";

const picker = (page, label) =>
  page.getByText(label, { exact: true }).locator("xpath=following-sibling::div[1]/div[1]");

async function openNewScripture(page) {
  await page.getByRole("button", { name: "New", exact: true }).last().click();
  await page.getByRole("menuitem", { name: "New Scripture" }).click();
  await page.waitForURL(/\/set\//);
}

async function choose(page, label, abbr, name) {
  const search = page.getByRole("textbox", { name: `Search ${label}` });
  const opened = await search.waitFor({ state: "visible", timeout: 1500 }).then(
    () => true,
    () => false,
  );
  if (!opened) await picker(page, label).click();
  await search.fill(abbr);
  await page.getByRole("button", { name }).first().click();
  await expect(picker(page, label)).toHaveText(abbr);
}

test("scripture", async ({ page, uat }) => {
  const slides = page.locator('div[style*="aspect-ratio: 1920 / 1080"]');
  const bothShow = async () => {
    const slide = slides.filter({ hasText: KJV });
    await expect(slide).toHaveCount(1);
    await expect(slide).toContainText(NKJV);
    await expect(slide).toContainText("John 3:16 KJV");
    await expect(slide).toContainText("John 3:16 NKJV");
  };

  await signIn(uat);
  await uat.open("/");
  await uat.act(
    "Click New beside the Catalogue, then New Scripture, and look up John 3:16 in KJV",
    page.getByRole("button", { name: "New", exact: true }).last(),
    async () => {
      await openNewScripture(page);
      await choose(page, "Version", "KJV", "KJV King James Version");
      await page.getByRole("textbox", { name: /^e\.g\. John 3/ }).fill("John 3:16");
      await page.getByRole("button", { name: "Import" }).click();
    },
  );
  await uat.check("→ The verse text loads into the slides", slides.first(), async () => {
    const slide = slides.filter({ hasText: KJV });
    await expect(slide).toHaveCount(1);
    await expect(slide).toContainText("whosoever believeth in him should not perish");
    await expect(slide).toContainText("John 3:16 KJV");
  });

  await uat.act(
    "Add a second version",
    page.getByRole("button", { name: "Settings" }),
    async (el) => {
      await el.click();
      const settings = page.getByRole("dialog", { name: "Scripture Settings" });
      await settings.getByRole("switch", { name: "Two versions" }).click();
      await expect(settings.getByRole("switch", { name: "Two versions" })).toBeChecked();
      await settings.getByRole("button", { name: "Done" }).click();
      await choose(page, "2nd version", "NKJV", "NKJV New King James Version");
    },
  );
  await uat.check("→ Both versions show", slides.first(), bothShow);

  await uat.act("Reload the page", page.locator("body"), () => page.reload());
  await uat.check("→ The passage and both versions are still there", slides.first(), async () => {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("John 3:16 KJV");
    await expect(picker(page, "1st version")).toHaveText("KJV");
    await expect(picker(page, "2nd version")).toHaveText("NKJV");
    await bothShow();
  });
});

test("scripture~no-key-default", async ({ page, uat }) => {
  await signIn(uat);
  await uat.open("/");
  await uat.act(
    "With no YouVersion key set, start a new scripture passage and open the version list",
    page.getByRole("button", { name: "New", exact: true }).last(),
    async () => {
      await openNewScripture(page);
      await picker(page, "Version").click();
    },
  );
  await uat.check(
    "→ The passage starts in the version this person used most recently (ESV for a person who has used none), and NIV is not offered",
    picker(page, "Version"),
    async (el) => {
      await expect(page.getByRole("textbox", { name: "Search Version" })).toBeVisible();
      await expect(page.getByRole("button", { name: /^ESV / }).first()).toBeVisible();
      const recent = page.getByText("Recently used", { exact: true });
      const expected = (await recent.count())
        ? (await recent.locator("xpath=following-sibling::button[1]/span[1]").textContent()).trim()
        : "ESV";
      await expect(el).toHaveText(expected);
      await expect(page.getByRole("button", { name: /^NIV\b/ })).toHaveCount(0);
      await expect(page.getByText(/\bNIV\b/)).toHaveCount(0);
    },
  );
});
