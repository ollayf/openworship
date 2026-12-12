import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

test("recently-deleted", async ({ page, uat }) => {
  const title = `To delete ${Date.now().toString(36)}`;
  const main = page.getByRole("main");
  const catalogue = main
    .locator("section")
    .filter({ has: page.getByRole("heading", { level: 2, name: "Catalogue" }) });
  const entry = catalogue.getByRole("listitem").filter({ hasText: title });

  await signIn(uat);
  await uat.open("/");
  await uat.act(
    'Make a song called "To delete", then delete it',
    page.getByRole("button", { name: "New", exact: true }).last(),
    async (el) => {
      await el.click();
      await page.getByRole("menuitem", { name: "New Song" }).click();
      await page.waitForURL(/\/set\//);
      await page.getByRole("heading", { level: 1 }).click();
      const name = page.getByRole("banner").getByRole("textbox").first();
      await name.fill(title);
      await name.press("Enter");
      await page
        .getByRole("textbox", { name: /^Paste lyrics here/ })
        .fill("[Verse 1]\nA song to delete");
      await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.getByRole("banner").getByRole("button", { name: "Delete" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
      await page.waitForURL((u) => u.pathname === "/");
    },
  );
  await uat.check("→ It leaves the catalogue", catalogue, async () => {
    await expect(catalogue.getByRole("link", { name: "Edit item" }).first()).toBeVisible();
    await expect(entry).toHaveCount(0);
  });

  await uat.act(
    "Open Recently deleted and restore it",
    page.getByRole("button", { name: "Settings" }),
    async (el) => {
      await el.click();
      await page
        .getByRole("dialog", { name: "Account Settings" })
        .getByRole("button", { name: "View" })
        .click();
      const row = page
        .getByRole("dialog", { name: "Recently deleted" })
        .getByRole("listitem")
        .filter({ hasText: title });
      await expect(row).toContainText("Song");
      await row.getByRole("button", { name: "Restore" }).click();
      await expect(row).toHaveCount(0);
      for (const name of ["Recently deleted", "Account Settings"]) {
        await page.getByRole("dialog", { name }).getByRole("button", { name: "Close" }).click();
        await expect(page.getByRole("dialog", { name })).toHaveCount(0);
      }
    },
  );
  await uat.check("→ It is back in the catalogue", entry, async (el) => {
    await expect(el).toBeVisible();
    await expect(el).toContainText("song");
  });
});
