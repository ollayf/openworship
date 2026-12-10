import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

const stamp = () => Date.now().toString(36);

const newButton = (heading) =>
  heading
    .locator("xpath=ancestor::*[.//button[normalize-space()='New']][1]")
    .getByRole("button", { name: "New", exact: true });

test("home", async ({ page, uat }, testInfo) => {
  test.setTimeout(90000);
  const phone = !!testInfo.project.use?.isMobile;
  const sets = page.getByRole("heading", { name: "Sets", exact: true });
  const catalogue = page.getByRole("heading", { name: "Catalogue", exact: true });
  const intro = page.getByRole("button", { name: "New Item" });
  const tabs = page.getByRole("navigation");

  await uat.act(
    "Sign in. If Home shows the first-time intro, make a song with a title and go back to Home",
    page.locator("body"),
    async () => {
      await signIn(uat);
      await uat.open("/");
      await expect(sets.or(catalogue).or(intro).first()).toBeVisible({ timeout: 20000 });
      if (await intro.isVisible()) {
        await intro.click();
        await page.getByRole("menuitem", { name: "New Song" }).click();
        await page.waitForURL(/\/set\//);
        await page.getByRole("heading", { level: 1 }).click();
        const name = page.getByRole("banner").getByRole("textbox").first();
        await name.fill(`Home Song ${stamp()}`);
        await name.press("Enter");
        await page.waitForLoadState("networkidle");
        await uat.open("/");
      }
      await expect(sets.or(catalogue).first()).toBeVisible({ timeout: 20000 });
    },
  );

  await uat.check(
    "→ Home shows Sets and the Catalogue, each with its own New button (on a phone the Catalogue is its own tab in the bottom bar)",
    phone ? tabs : page.getByRole("main"),
    async () => {
      if (!phone) {
        await expect(sets).toBeVisible();
        await expect(newButton(sets)).toBeVisible();
        await expect(catalogue).toBeVisible();
        await expect(newButton(catalogue)).toBeVisible();
        return;
      }
      const catalogueTab = tabs.getByRole("link", { name: "Catalogue", exact: true });
      await expect(catalogueTab).toBeVisible();
      await tabs.getByRole("link", { name: "Sets", exact: true }).click();
      await expect(sets).toBeVisible();
      await expect(newButton(sets)).toBeVisible();
      await expect(catalogue).toHaveCount(0);
      await catalogueTab.click();
      await expect(catalogue).toBeVisible();
      await expect(newButton(catalogue)).toBeVisible();
    },
  );
});
