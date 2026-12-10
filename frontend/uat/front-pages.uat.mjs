import { test, expect } from "./uat-fixture.mjs";

test("front-pages", async ({ page, uat }) => {
  await uat.act("Open /", page.locator("body"), () => uat.open("/"));
  await uat.check(
    "→ The signed-out home page renders, with the footer",
    page.getByRole("link", { name: "About", exact: true }),
    async () => {
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByRole("link", { name: "Legal", exact: true })).toBeVisible();
    },
  );
  await uat.act(
    "Click About in the footer",
    page.getByRole("link", { name: "About", exact: true }),
  );
  await uat.check("→ The About page renders with its heading", page.getByRole("main"), async () => {
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeAttached();
  });
  await uat.act("Open /legal", page.locator("body"), () => uat.open("/legal"));
  await uat.check("→ The Legal page renders with its heading", page.getByRole("main"), async () => {
    await expect(page.getByRole("heading", { level: 1 })).toBeAttached();
  });
  await uat.act("Open /updates", page.locator("body"), () => uat.open("/updates"));
  await uat.check(
    "→ The Updates page renders with at least one update",
    page.getByRole("main").getByRole("listitem").first(),
  );
});

test("front-pages~updates-link", async ({ page, uat }) => {
  const footerUpdates = page
    .getByRole("link", { name: "Updates", exact: true })
    .filter({ visible: true })
    .last();
  await uat.act("Open / signed out", page.locator("body"), () => uat.open("/"));
  await uat.check("→ The front page's footer has an Updates link", footerUpdates);
  await uat.act("Click Updates in the footer", footerUpdates);
  await uat.check(
    "→ The Updates page opens with at least one update",
    page.getByRole("main").getByRole("listitem").first(),
    async () => {
      await expect(page).toHaveURL(/\/updates$/);
      await expect(page.getByRole("main").getByRole("listitem").first()).toBeVisible();
    },
  );
});
