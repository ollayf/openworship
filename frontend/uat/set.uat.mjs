import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

const stamp = () => Date.now().toString(36);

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

async function endSession(page) {
  await page.getByRole("banner").getByRole("button", { name: "End session" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "End session" }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: "End session" })).toHaveCount(
    0,
  );
}

test("set", async ({ page, uat }) => {
  const id = stamp();
  const songA = `Set A ${id}`;
  const songB = `Set B ${id}`;
  const renamed = `UAT Set ${id}`;
  const main = page.getByRole("main");
  const cardOf = (inside) =>
    inside.locator("xpath=ancestor::div[contains(@class,'rounded-3xl')][1]");
  const card = cardOf(main.getByRole("button", { name: "Done", exact: true }));
  let present = "";
  const songSection = page.locator('section[id^="set-section-"]').filter({ hasText: songA });
  const shows = async (section) => {
    await expect(section.getByRole("button", { name: /^Chorus line one/ })).toHaveCount(2);
    await expect(section.getByRole("button", { name: /^Verse line one/ })).toHaveCount(0);
  };

  await signIn(uat);
  await uat.act(
    "Make two songs (one with a Verse 1 and a Chorus 1, one line each), then on Home click New beside Sets, click Edit on the new set, and add both songs from its search box",
    page.locator("body"),
    async () => {
      await makeSong(page, uat, songA, "[Verse 1]\nVerse line one\n\n[Chorus 1]\nChorus line one");
      await makeSong(page, uat, songB, "Only line");
      await uat.open("/");
      await expect(main.getByText(songA).first()).toBeVisible();
      const presentLinks = () =>
        main
          .getByRole("link", { name: "Present" })
          .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
      const before = new Set(await presentLinks());
      await page.getByRole("button", { name: "New", exact: true }).first().click();
      await expect
        .poll(async () => (await presentLinks()).find((h) => !before.has(h)) ?? "")
        .not.toBe("");
      present = (await presentLinks()).find((h) => !before.has(h));
      await cardOf(main.locator(`a[href="${present}"]`))
        .getByRole("button", { name: "Edit" })
        .click();
      const search = card.getByPlaceholder("Search for an item and add more!");
      await search.fill(songA);
      await card.getByRole("button", { name: `${songA} song` }).click();
      await search.fill(songB);
      await card.getByRole("button", { name: `${songB} song` }).click();
    },
  );
  const rows = () => card.getByRole("list").getByRole("listitem");
  await uat.check(
    "→ Both songs are in the set, in the order added",
    card.getByRole("list"),
    async () => {
      await expect(rows()).toHaveCount(2);
      await expect(rows().nth(0)).toContainText(songA);
      await expect(rows().nth(1)).toContainText(songB);
    },
  );

  await uat.act("Drag the second song above the first", rows().nth(1), async (el) => {
    await el.dragTo(rows().nth(0));
  });
  await uat.check("→ They swap places", card.getByRole("list"), async () => {
    await expect(rows().nth(0)).toContainText(songB);
    await expect(rows().nth(1)).toContainText(songA);
  });

  await uat.act(
    "Click Done, then Present on the set; on the song with two sections press Arrange sections, press Add section and choose Chorus 1, press Remove Verse 1, then press Done arranging",
    card.getByRole("button", { name: "Done", exact: true }),
    async (el) => {
      await el.click();
      await main.locator(`a[href="${present}"]`).click();
      await page.waitForURL(/\/present/);
      await songSection.getByRole("button", { name: "Arrange sections" }).click();
      await songSection.getByRole("button", { name: "Add section" }).click();
      await page.getByRole("menuitem", { name: "Chorus 1" }).click();
      await songSection.getByRole("button", { name: "Remove Verse 1" }).click();
      await songSection.getByRole("button", { name: "Done arranging" }).click();
    },
  );
  await uat.check(
    "→ The song's slides show Chorus 1 twice and leave Verse 1 out",
    songSection,
    async () => shows(songSection),
  );

  await uat.act(
    "Click Home, click Edit on the set, click its name and type a new one, click Done, then reload the page",
    page.getByRole("link", { name: "Home" }),
    async (el) => {
      await el.click();
      await page.waitForURL((u) => u.pathname === "/");
      await cardOf(main.locator(`a[href="${present}"]`))
        .getByRole("button", { name: "Edit" })
        .click();
      await card.getByRole("heading", { level: 3 }).click();
      const name = card.getByRole("textbox").first();
      await name.fill(renamed);
      await name.press("Enter");
      await card.getByRole("button", { name: "Done", exact: true }).click();
      await page.waitForLoadState("networkidle");
      await page.reload();
    },
  );
  const renamedCard = main
    .getByRole("heading", { level: 3, name: renamed })
    .locator("xpath=ancestor::div[contains(@class,'rounded-3xl')][1]");
  await uat.check(
    "→ The set shows its new name with the songs in the swapped order",
    renamedCard,
    async () => {
      const kept = renamedCard.getByRole("list").getByRole("listitem");
      await expect(kept).toHaveCount(2);
      await expect(kept.nth(0)).toContainText(songB);
      await expect(kept.nth(1)).toContainText(songA);
    },
  );

  await uat.act(
    "Click Present on the set",
    renamedCard.getByRole("link", { name: "Present" }),
    async (el) => {
      await el.click();
      await page.waitForURL(/\/present/);
    },
  );
  await uat.check(
    "→ The song still shows Chorus 1 twice and leaves Verse 1 out",
    songSection,
    async () => shows(songSection),
  );
  await endSession(page);
});
