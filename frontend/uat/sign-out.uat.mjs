import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

test("sign-out", async ({ page, uat }) => {
  await uat.open("/login");
  await uat.act("Sign in, then sign out", page.locator("body"), async () => {
    await signIn(uat);
    await uat.open("/");
    await page.getByRole("banner").getByRole("button", { name: "Sign out" }).click();
    await page
      .getByRole("alertdialog", { name: "Sign out?" })
      .getByRole("button", { name: "Sign out" })
      .click();
  });
  await uat.check(
    "→ Back on the signed-out home",
    page.getByRole("button", { name: "Sign In" }).or(page.getByRole("link", { name: "Sign In" })),
    async (el) => {
      await expect(page).toHaveURL((u) => u.pathname === "/");
      await expect(el).toBeVisible();
      await expect(page.getByText(/Not saved without an account/i)).toBeVisible();
      await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Settings" })).toHaveCount(0);
    },
  );
});
