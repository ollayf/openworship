import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

test("message", async ({ page, uat }) => {
  const slides = page.locator('div[style*="aspect-ratio: 1920 / 1080"]');
  const slideWith = (text) => slides.filter({ hasText: text });
  const own = async (text, others) => {
    await expect(slideWith(text)).toHaveCount(1);
    for (const o of others) await expect(slideWith(text)).not.toContainText(o);
  };
  const addPoint = async (kind) => {
    await page.getByRole("button", { name: "Add a point" }).click();
    await page.getByRole("menuitem", { name: kind }).click();
  };
  const type = async (box, text) => {
    await box.click();
    await page.keyboard.type(text);
  };

  await signIn(uat);
  await uat.open("/");
  await uat.act(
    "Click New beside the Catalogue, then New Scripture",
    page.getByRole("button", { name: "New", exact: true }).last(),
    async (el) => {
      await el.click();
      await page.getByRole("menuitem", { name: "New Scripture" }).click();
      await page.waitForURL(/\/set\//);
    },
  );
  await uat.check(
    "→ The scripture editor opens, with Add a point under Import",
    page.getByRole("button", { name: "Add a point" }),
    async (el) => {
      await expect(page.getByRole("button", { name: "Import" })).toBeVisible();
      await expect(el).toBeVisible();
    },
  );

  await uat.act(
    "Click Add a point, then Statement, and type a short statement",
    page.getByRole("button", { name: "Add a point" }),
    async () => {
      await addPoint("Statement");
      await type(page.getByRole("textbox").last(), "God is faithful");
    },
  );
  await uat.check("→ The statement shows as its own slide", slideWith("God is faithful"), () =>
    own("God is faithful", []),
  );

  await uat.act(
    "Click Add a point, then Quote, and type a quote with who said it",
    page.getByRole("button", { name: "Add a point" }),
    async () => {
      await addPoint("Quote");
      await type(page.getByRole("textbox").nth(-2), "Grace upon grace");
      await type(page.getByRole("textbox").last(), "John");
    },
  );
  await uat.check(
    "→ The quote shows as its own slide, with who said it",
    slideWith("Grace upon grace"),
    async () => {
      await own("Grace upon grace", ["God is faithful"]);
      await expect(slideWith("Grace upon grace")).toContainText("John");
    },
  );

  await uat.act(
    "Click Add a point, then Bullet points, and type a title and two bullets",
    page.getByRole("button", { name: "Add a point" }),
    async () => {
      await addPoint("Bullet points");
      await type(page.getByRole("textbox").nth(-2), "Three things");
      await type(page.getByRole("textbox").last(), "Pray");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Give");
    },
  );
  await uat.check(
    "→ The bullets show as their own slide, under their title",
    slideWith("Three things"),
    async () => {
      await own("Three things", ["God is faithful", "Grace upon grace"]);
      await expect(slideWith("Three things")).toContainText("Pray");
      await expect(slideWith("Three things")).toContainText("Give");
    },
  );

  await uat.act("Reload the page", page.locator("body"), async () => {
    await page.waitForLoadState("networkidle");
    await page.reload();
  });
  await uat.check("→ The three slides are still there, in order", slides.first(), async () => {
    await expect(slides).toHaveCount(3);
    await expect(slides.nth(0)).toContainText("God is faithful");
    await expect(slides.nth(1)).toContainText("Grace upon grace");
    await expect(slides.nth(2)).toContainText("Three things");
  });
});
