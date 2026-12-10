import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

async function makeSong(page, uat, title, lyrics) {
  await uat.open("/");
  await page.getByRole("button", { name: "New", exact: true }).last().click();
  await page.getByRole("menuitem", { name: "New Song" }).click();
  await page.waitForURL(/\/set\//);
  await page.getByRole("heading", { level: 1 }).click();
  const name = page.getByRole("banner").getByRole("textbox").first();
  await name.fill(title);
  await name.press("Enter");
  await page.getByRole("textbox", { name: /^Paste lyrics here/ }).fill(lyrics);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await page.waitForLoadState("networkidle");
}

async function presentTwoSongs(page, uat) {
  const id = Date.now().toString(36);
  const a = `Present A ${id}`;
  const b = `Present B ${id}`;
  await makeSong(page, uat, a, "Alpha one\n---\nAlpha two");
  await makeSong(page, uat, b, "Bravo one\n---\nBravo two");
  await uat.open("/");
  const main = page.getByRole("main");
  await expect(main.getByText(a).first()).toBeVisible();
  const hrefs = () =>
    main
      .getByRole("link", { name: "Present" })
      .evaluateAll((links) => links.map((l) => l.getAttribute("href")));
  const before = new Set(await hrefs());
  await page.getByRole("button", { name: "New", exact: true }).first().click();
  await expect.poll(async () => (await hrefs()).find((h) => !before.has(h)) ?? "").not.toBe("");
  const present = (await hrefs()).find((h) => !before.has(h));
  const cardOf = (inside) =>
    inside.locator("xpath=ancestor::div[contains(@class,'rounded-3xl')][1]");
  await cardOf(main.locator(`a[href="${present}"]`))
    .getByRole("button", { name: "Edit" })
    .click();
  const card = cardOf(main.getByRole("button", { name: "Done", exact: true }));
  const search = card.getByPlaceholder("Search for an item and add more!");
  await search.fill(a);
  await card.getByRole("button", { name: `${a} song` }).click();
  await search.fill(b);
  await card.getByRole("button", { name: `${b} song` }).click();
  await expect(card.getByRole("listitem")).toHaveCount(2);
  await card.getByRole("button", { name: "Done", exact: true }).click();
  return main.locator(`a[href="${present}"]`);
}

const slide = (page, text) =>
  page.getByRole("main").getByRole("button", { name: new RegExp(`^${text} \\d+$`) });
const preview = (page) =>
  page
    .getByRole("complementary")
    .filter({ hasText: "Output preview" })
    .locator('div[style*="aspect-ratio"]')
    .first();

async function endSession(page) {
  await page.getByRole("banner").getByRole("button", { name: "End session" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "End session" }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: "End session" })).toHaveCount(
    0,
  );
}

test("present", async ({ page, uat }) => {
  await signIn(uat);
  await uat.act(
    "Make two new songs of at least two slides each for this Case and a new set holding both, so neither song is on the output already; then on Home click Present on that set",
    page.locator("body"),
    async () => {
      const presentLink = await presentTwoSongs(page, uat);
      await presentLink.click();
      await page.waitForURL(/\/present/);
    },
  );
  const banner = page.getByRole("banner");
  await uat.check(
    "→ Present shows the set's slides, Share and End session show in the top bar because presenting started the Live session, and the Output preview shows no slide until one is clicked",
    slide(page, "Alpha one"),
    async (el) => {
      await expect(el).toBeVisible();
      await expect(slide(page, "Bravo two")).toBeVisible();
      await expect(banner.getByRole("button", { name: "Share" })).toBeVisible();
      await expect(banner.getByRole("button", { name: "End session" })).toBeVisible();
      await expect(
        page.getByRole("complementary").getByText("No slide selected").first(),
      ).toBeVisible();
    },
  );

  let output;
  await uat.act(
    "Click Output in the top bar",
    banner.getByRole("button", { name: "Output" }),
    async (el) => {
      const opened = page.context().waitForEvent("page");
      await el.click();
      output = await opened;
      await output.waitForLoadState();
    },
  );
  await uat.check("→ An Output window opens on /output", output.locator("body"), async () => {
    await expect(output).toHaveURL(/\/output$/);
  });

  await uat.act("Click the first slide in Present", slide(page, "Alpha one"));
  await uat.check(
    "→ The Output preview and the Output window show that slide",
    preview(page),
    async (el) => {
      await expect(el).toContainText("Alpha one");
      await expect(output.locator("body")).toContainText("Alpha one");
    },
  );

  await uat.act(
    "Click a later slide of the same song, then press ← and →",
    slide(page, "Alpha two"),
    async (el) => {
      await el.click();
      await expect(output.locator("body")).toContainText("Alpha two");
      await page.keyboard.press("ArrowLeft");
      await expect(output.locator("body")).toContainText("Alpha one");
      await page.keyboard.press("ArrowRight");
    },
  );
  await uat.check("→ The Output window follows each move", output.locator("body"), async (el) => {
    await expect(el).toContainText("Alpha two");
  });

  const overlay = output.locator("div.pointer-events-none.absolute.inset-0.bg-black");
  await uat.act("Press Stop (or Esc)", page.getByRole("button", { name: "Stop", exact: true }));
  await uat.check(
    "→ The output fades to black, and Present offers no Clear control",
    overlay,
    async (el) => {
      await expect(el).toHaveCSS("opacity", "1");
      await expect(page.getByRole("button", { name: "Clear", exact: true })).toHaveCount(0);
    },
  );

  await uat.act("Press Esc again", page.locator("body"), () => page.keyboard.press("Escape"));
  await uat.check("→ The slide comes back on the output", output.locator("body"), async (el) => {
    await expect(overlay).toHaveCSS("opacity", "0");
    await expect(el).toContainText("Alpha two");
  });
  await endSession(page);
});

test("present~arrows-cross-items", async ({ page, uat }) => {
  await signIn(uat);
  const presentLink = await presentTwoSongs(page, uat);
  await uat.act(
    "Present a set with two songs of at least two slides each (made first when there is none), and click the first song's last slide",
    presentLink,
    async (el) => {
      await el.click();
      await page.waitForURL(/\/present/);
      await slide(page, "Alpha two").click();
    },
  );
  await uat.check("→ That slide shows in the Output preview", preview(page), async (el) => {
    await expect(el).toContainText("Alpha two");
  });
  await uat.act("Press →", page.locator("body"), () => page.keyboard.press("ArrowRight"));
  await uat.check("→ The second song's first slide shows", preview(page), async (el) => {
    await expect(el).toContainText("Bravo one");
  });
  await uat.act("Press ←", page.locator("body"), () => page.keyboard.press("ArrowLeft"));
  await uat.check("→ The first song's last slide shows again", preview(page), async (el) => {
    await expect(el).toContainText("Alpha two");
  });
  await uat.act(
    "Click the second song's last slide (the set's last), then press →",
    slide(page, "Bravo two"),
    async (el) => {
      await el.click();
      await page.keyboard.press("ArrowRight");
    },
  );
  await uat.check("→ It stays on that slide, the end of the set", preview(page), async (el) => {
    await expect(el).toContainText("Bravo two");
  });
  await uat.act(
    "Click the first song's first slide (the set's first), then press ←",
    slide(page, "Alpha one"),
    async (el) => {
      await el.click();
      await page.keyboard.press("ArrowLeft");
    },
  );
  await uat.check("→ It stays on that slide, the start of the set", preview(page), async (el) => {
    await expect(el).toContainText("Alpha one");
  });
  await endSession(page);
});
