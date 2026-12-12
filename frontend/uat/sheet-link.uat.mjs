import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

const stamp = () => Date.now().toString(36);

const VERSE = Array.from({ length: 6 }, (_, n) => [
  `(G)Morning light ${n + 1} is (C)breaking`,
  `(D)Over hill ${n + 1} and (G)sea`,
]).flat();
const LYRICS = [
  "[Verse 1]",
  ...VERSE,
  "",
  "[Chorus 1]",
  "(C)Holy holy (G)holy",
  "(D)Lord of all the (G)earth",
  "---",
  "(Em)Every voice is (C)singing",
  "(D)Glory to the (G)King",
].join("\n");

async function atComputerSize(browser, uat, testInfo) {
  const use = testInfo.project.use || {};
  const ctx = await browser.newContext({
    baseURL: use.baseURL,
    viewport: { width: 1440, height: 900 },
  });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await ctx.newPage();
  await signIn(uat, 0, page);
  return { ctx, page };
}

async function makeSong(page, title, lyrics) {
  await page.goto("/");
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

async function presentNewSet(page, titles) {
  const main = page.getByRole("main");
  const cardOf = (inside) =>
    inside.locator("xpath=ancestor::div[contains(@class,'rounded-3xl')][1]");
  await page.goto("/");
  await expect(main.getByText(titles[0]).first()).toBeVisible({ timeout: 15000 });
  const presentLinks = () =>
    main
      .getByRole("link", { name: "Present" })
      .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
  const before = new Set(await presentLinks());
  await page.getByRole("button", { name: "New", exact: true }).first().click();
  await expect
    .poll(async () => (await presentLinks()).find((h) => !before.has(h)) ?? "")
    .not.toBe("");
  const present = (await presentLinks()).find((h) => !before.has(h));
  await cardOf(main.locator(`a[href="${present}"]`))
    .getByRole("button", { name: "Edit" })
    .click();
  const card = cardOf(main.getByRole("button", { name: "Done", exact: true }));
  const search = card.getByPlaceholder("Search for an item and add more!");
  for (const title of titles) {
    await search.fill(title);
    await card.getByRole("button", { name: `${title} song`, exact: true }).click();
  }
  await expect(card.getByRole("list").getByRole("listitem")).toHaveCount(titles.length);
  await card.getByRole("button", { name: "Done", exact: true }).click();
  await main.locator(`a[href="${present}"]`).click();
  await page.waitForURL(/\/present/);
  await expect(page.getByRole("button", { name: "End session", exact: true })).toBeVisible({
    timeout: 15000,
  });
}

async function endSession(page) {
  await page.getByRole("button", { name: "End session", exact: true }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "End session", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "End session", exact: true })).toHaveCount(0);
}

async function endIfLive(page) {
  if (!page) return;
  const end = page.getByRole("button", { name: "End session", exact: true });
  if (await end.isVisible().catch(() => false)) await endSession(page).catch(() => {});
}

const chordsIn = (area) =>
  area
    .locator("span.inline-block > span:first-child")
    .evaluateAll((els) => els.map((e) => e.textContent.trim()).filter(Boolean));

const chordPairs = (area) =>
  area.evaluate((root) =>
    [...root.querySelectorAll("span.inline-block")]
      .map((col) => {
        const [chord, word] = col.children;
        if (!chord || !word) return null;
        const c = chord.getBoundingClientRect();
        const w = word.getBoundingClientRect();
        return {
          chord: chord.textContent.trim(),
          word: word.textContent.trim(),
          above: c.bottom <= w.top + 1 && c.left < w.right && w.left < c.right,
        };
      })
      .filter((p) => p && p.chord),
  );

const wordsIn = (area) =>
  area.evaluate((root) => {
    const copy = root.cloneNode(true);
    copy.querySelectorAll("span.inline-block > span:first-child").forEach((c) => c.remove());
    return [...copy.querySelectorAll("p")]
      .map((p) => p.textContent.replace(/\s+/g, " ").trim())
      .join("\n");
  });

const repeat = (pattern, times) => Array.from({ length: times }, () => pattern).flat();

test("sheet-link", async ({ page, uat, browser }, testInfo) => {
  test.setTimeout(240000);
  const id = stamp();
  const song = `Sheet Song ${id}`;
  const reader = page;
  const sheetScroller = reader
    .getByRole("button", { name: "Pin Verse 1" })
    .locator("xpath=ancestor::div[contains(@class,'overflow-y-auto')][1]");
  const verseBlock = reader
    .getByRole("button", { name: "Pin Verse 1" })
    .locator("xpath=ancestor::div[contains(@class,'space-y')][1]");
  const settings = reader.getByRole("button", { name: "Settings" });
  const chordSwitch = reader.getByRole("switch", { name: "Show chords" });
  const flipChords = async () => {
    await settings.click();
    await chordSwitch.click();
    await settings.click();
    await expect(chordSwitch).toHaveCount(0);
  };
  let ctx = null;
  let presenter = null;
  let editor = null;
  let link = "";
  try {
    ({ ctx, page: presenter } = await atComputerSize(browser, uat, testInfo));
    const sheetRegion = presenter
      .getByRole("dialog")
      .getByRole("region", { name: "Sheet link", exact: true });

    await uat.act(
      "In a signed-in session at computer size, present a set holding a song with chords and a Verse 1 and a Chorus 1 (made first when there is none, chords typed in round brackets), open Share and copy the Sheet link",
      presenter.locator("body"),
      async () => {
        await makeSong(presenter, song, LYRICS);
        await presentNewSet(presenter, [song]);
        await presenter.getByRole("button", { name: "Share", exact: true }).click();
        await sheetRegion.getByRole("button", { name: "Copy Sheet link" }).click();
        await expect
          .poll(() => presenter.evaluate(() => navigator.clipboard.readText()))
          .toMatch(/^https?:\/\//);
        link = await presenter.evaluate(() => navigator.clipboard.readText());
      },
    );
    await uat.check(
      "→ The Sheet link shows, its address ending in /sheet/ and a code",
      sheetRegion,
      async (el) => {
        expect(new URL(link).pathname).toMatch(/^\/sheet\/[A-Za-z0-9_-]{6,}$/);
        await expect(el).toContainText(link);
      },
    );

    await uat.act(
      "Open it in a separate signed-out session on this device",
      sheetRegion,
      async () => {
        await presenter.keyboard.press("Escape");
        await expect(presenter.getByRole("dialog")).toHaveCount(0);
        await reader.goto(link);
      },
    );
    await uat.check(
      "→ The whole set shows, each song on one scrolling page with its section labels, and chords show above the words without being turned on",
      sheetScroller,
      async (el) => {
        await expect(reader.getByRole("button", { name: song, exact: true })).toBeVisible();
        await expect(el.locator("p", { hasText: /^Verse 1$/ })).toBeVisible();
        await expect(el.locator("p", { hasText: /^Chorus 1$/ })).toBeAttached();
        await expect.poll(() => wordsIn(el)).toContain("Glory to the King");
        expect(await el.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
        await expect
          .poll(() => chordPairs(el))
          .toContainEqual({ chord: "G", word: "Morning", above: true });
        await expect
          .poll(() => chordPairs(el))
          .toContainEqual({ chord: "C", word: "Holy", above: true });
      },
    );

    await uat.act(
      "In Present, click the first slide of Chorus 1",
      presenter.getByRole("button", { name: /^Holy holy holy/ }),
    );
    const current = reader.locator('[aria-current="true"]');
    await uat.check(
      "→ The Sheet page marks Chorus 1 as current and scrolls to it",
      current,
      async (el) => {
        await expect(current).toHaveCount(1, { timeout: 15000 });
        await expect(el.locator("p", { hasText: /^Chorus 1$/ })).toBeVisible();
        await expect.poll(() => wordsIn(el)).toContain("Holy holy holy");
        expect(await wordsIn(el)).toContain("Glory to the King");
        expect(await wordsIn(el)).not.toContain("Morning light");
        await expect.poll(() => sheetScroller.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
        await expect(el.locator("p", { hasText: /^Chorus 1$/ })).toBeInViewport();
      },
    );

    await uat.act("On the Sheet page, hide chords", settings, flipChords);
    await uat.check("→ The chords disappear and the lyrics stay", sheetScroller, async (el) => {
      await expect.poll(() => chordsIn(el)).toEqual([]);
      await expect(el).toContainText("Morning light 1 is breaking");
      await expect(el).toContainText("Glory to the King");
      await expect(reader.getByRole("button", { name: "letters", exact: true })).toHaveCount(0);
    });

    await uat.act("Reload the Sheet page", reader.locator("body"), () => reader.reload());
    await uat.check("→ Chords stay hidden, as this reader chose", sheetScroller, async (el) => {
      await expect(el).toContainText("Morning light 1 is breaking");
      await expect.poll(() => chordsIn(el)).toEqual([]);
      await expect(reader.getByRole("button", { name: "letters", exact: true })).toHaveCount(0);
    });

    let afterKey = [];
    await uat.act(
      "Show chords again, change the key, and switch to numbers",
      settings,
      async () => {
        await flipChords();
        await expect.poll(() => chordsIn(verseBlock)).toEqual(repeat(["G", "C", "D", "G"], 6));
        await reader.getByRole("button", { name: "G", exact: true }).click();
        await reader.getByRole("menuitem", { name: "A", exact: true }).click();
        await expect(reader.getByRole("button", { name: "A", exact: true })).toBeVisible();
        afterKey = await chordsIn(verseBlock);
        await reader.getByRole("button", { name: "numbers", exact: true }).click();
      },
    );
    await uat.check("→ The chords change on the Sheet page", verseBlock, async (el) => {
      expect(afterKey).toEqual(repeat(["A", "D", "E", "A"], 6));
      await expect.poll(() => chordsIn(el)).toEqual(repeat(["1", "4", "5", "1"], 6));
    });

    const editItem = presenter.getByRole("link", { name: "Edit item" }).first();
    await uat.act("In the signed-in session, open the song in the editor", editItem, async (el) => {
      const href = await el.getAttribute("href");
      editor = await ctx.newPage();
      await editor.goto(href);
      await expect(editor.getByRole("heading", { level: 1, name: song })).toBeVisible();
    });
    const chordSheet = () =>
      editor.getByRole("button", { name: /the chord sheet$/ }).locator("xpath=..");
    await uat.check(
      "→ Its key and chords are unchanged",
      editor.getByRole("button", { name: /the chord sheet$/ }),
      async (el) => {
        await expect(el).toContainText(/Key of G/i);
        await expect(editor.getByRole("button", { name: "G", exact: true }).first()).toBeVisible();
        await expect
          .poll(() => chordPairs(chordSheet()))
          .toContainEqual({ chord: "G", word: "Morning", above: true });
        await expect
          .poll(() => chordPairs(chordSheet()))
          .toContainEqual({ chord: "C", word: "breaking", above: true });
        await expect
          .poll(() => chordPairs(chordSheet()))
          .toContainEqual({ chord: "Em", word: "Every", above: true });
        const chords = (await chordPairs(chordSheet())).map((p) => p.chord);
        expect(chords.some((c) => /^\d/.test(c))).toBe(false);
        expect(chords).not.toContain("A");
      },
    );

    await uat.act(
      "In Present, click End session and confirm",
      presenter.getByRole("button", { name: "End session", exact: true }),
      async () => {
        await presenter.bringToFront();
        await endSession(presenter);
      },
    );
    await uat.check(
      "→ The Sheet page says the link has ended",
      reader.getByText("This link has ended."),
      (el) => expect(el).toBeVisible({ timeout: 15000 }),
    );
  } finally {
    await endIfLive(presenter);
    if (ctx) await ctx.close().catch(() => {});
  }
});
