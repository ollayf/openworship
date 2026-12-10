import { test, expect } from "./uat-fixture.mjs";

test("login-local", async ({ page, uat }) => {
  await uat.act("Open /login", page.locator("body"), () => uat.open("/login"));
  await uat.check(
    "→ Ada Operator, Ben Member and Cy Admin are offered as test people",
    page.getByText("Test sign-in"),
    async () => {
      for (const name of ["Ada Operator", "Ben Member", "Cy Admin"])
        await expect(page.getByRole("button", { name })).toBeVisible();
    },
  );
});
