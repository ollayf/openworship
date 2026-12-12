import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

const stamp = () => Date.now().toString(36);

const editor = (page) => ({
  lyrics: page.getByRole("textbox", { name: /^Paste lyrics here/ }),
  slides: page.locator('div[style*="aspect-ratio: 1920 / 1080"]'),
  sheet: page.getByRole("button", { name: /the chord sheet$/ }).locator("xpath=.."),
  notice: page.getByRole("region", { name: "No chords yet" }),
  chordSwitch: page.getByRole("switch", { name: /chord/i }),
  numbers: page.getByRole("button", { name: "numbers", exact: true }),
  letters: page.getByRole("button", { name: "letters", exact: true }),
  key: page.getByText("Key", { exact: true }),
});

async function openNewSong(page) {
  await page.getByRole("button", { name: "New", exact: true }).last().click();
  await page.getByRole("menuitem", { name: "New Song" }).click();
  await page.waitForURL(/\/set\//);
}

async function rename(page, name) {
  await page.getByRole("heading", { level: 1 }).click();
  const box = page.getByRole("banner").getByRole("textbox").first();
  await box.fill(name);
  await box.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
}

const linesOf = (slide) =>
  slide.locator('div[style*="pre-line"]').evaluateAll((els) => els.map((e) => e.textContent));

const chordsOver = (area) =>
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

const expectChordOver = async (area, chord, word) =>
  expect.poll(() => chordsOver(area)).toContainEqual({ chord, word, above: true });

test("song-chords", async ({ page, uat }) => {
  const title = `UAT Chords ${stamp()}`;
  const e = editor(page);

  await signIn(uat);
  await uat.open("/");
  await uat.act(
    "Click New beside the Catalogue, then New Song, and type a title and two lines with no chords",
    page.getByRole("button", { name: "New", exact: true }).last(),
    async () => {
      await openNewSong(page);
      await rename(page, title);
      await e.lyrics.fill("Grace that is greater\nLove that is stronger");
    },
  );
  await uat.check(
    "→ The editor has no Chords switch anywhere, and no key or letters-or-numbers controls",
    e.lyrics,
    async () => {
      await expect
        .poll(() => linesOf(e.slides.first()))
        .toEqual(["Grace that is greater", "Love that is stronger"]);
      await expect(e.chordSwitch).toHaveCount(0);
      await expect(page.getByText("Chords", { exact: true })).toHaveCount(0);
      await expect(e.numbers).toHaveCount(0);
      await expect(e.letters).toHaveCount(0);
      await expect(e.key).toHaveCount(0);
    },
  );

  await uat.act(
    "Type a chord in round brackets just before a word, such as (G)Grace",
    e.lyrics,
    async (el) => {
      await el.click();
      await page.keyboard.press("Meta+ArrowUp");
      await page.keyboard.type("(G)");
    },
  );
  await uat.check(
    "→ The chord shows above its word in the Chord sheet straight away, and the key and letters-or-numbers controls appear",
    e.sheet,
    async (el) => {
      await expectChordOver(el, "G", "Grace");
      await expect(e.numbers).toBeVisible();
      await expect(e.letters).toBeVisible();
      await expect(e.key).toBeVisible();
      await expect(e.chordSwitch).toHaveCount(0);
    },
  );

  await uat.act("Reload the page", page.locator("body"), () => page.reload());
  await uat.check(
    "→ The chord still shows above its word, with no switch to turn on",
    e.sheet,
    async (el) => {
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expectChordOver(el, "G", "Grace");
      await expect(e.chordSwitch).toHaveCount(0);
      await expect(page.getByText("Chords", { exact: true })).toHaveCount(0);
    },
  );
});

test("song-chords~no-chords-notice", async ({ browser, uat }) => {
  const id = stamp();
  const use = test.info().project.use;
  const context = await browser.newContext({
    baseURL: use.baseURL,
    viewport: use.viewport,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
    userAgent: use.userAgent,
  });
  try {
    const fresh = await context.newPage();
    const e = editor(fresh);
    await signIn(uat, 0, fresh);
    await uat.open("/", fresh);
    await expect
      .poll(() => fresh.evaluate(() => localStorage.getItem("no-chords-notice-v1")))
      .toBeNull();

    await uat.act(
      "In a fresh signed-in browser session (one where Don't show again was never pressed), click New beside the Catalogue, then New Song, and type a title and one line with no chords",
      fresh.getByRole("button", { name: "New", exact: true }).last(),
      async () => {
        await openNewSong(fresh);
        await rename(fresh, `UAT No Chords ${id}`);
        await e.lyrics.fill("Amazing grace how sweet the sound");
      },
    );
    await uat.check(
      "→ The chord panel shows a notice on the same page, with no link out, saying the song has no chords yet, that a chord is typed in round brackets just before the word it lands on, with a small example of a typed line and how it looks, and that a pasted chord sheet is picked up",
      e.notice,
      async (el) => {
        await expect(el).toBeVisible();
        await expect(el.getByRole("heading", { name: "No chords yet" })).toBeVisible();
        await expect(el).toContainText("This song has no chords yet");
        await expect(el).toContainText("round brackets just before the word it lands on");
        await expect(el.getByText("You type", { exact: true })).toBeVisible();
        await expect(el.locator("code")).toHaveText("(G)Amazing (C)grace");
        await expect(el.getByText("It shows", { exact: true })).toBeVisible();
        await expectChordOver(el, "G", "Amazing");
        await expectChordOver(el, "C", "grace");
        await expect(el).toContainText(/Pasting a chord sheet[\s\S]*picked up/);
        await expect(el.getByRole("link")).toHaveCount(0);
        await expect(fresh).toHaveURL(/\/set\//);
      },
    );

    await uat.act(
      "Press Don't show again in the notice",
      e.notice.getByRole("button", { name: "Don’t show again" }),
    );
    await uat.check("→ The notice goes", e.lyrics, async () => {
      await expect(e.notice).toHaveCount(0);
    });

    await uat.act(
      "Click Back, then New beside the Catalogue, then New Song, and type a line with no chords",
      fresh.getByRole("link", { name: "Back" }),
      async (el) => {
        await el.click();
        await fresh.waitForURL((u) => u.pathname === "/");
        await openNewSong(fresh);
        await e.lyrics.fill(`Be thou my vision ${id}`);
      },
    );
    await uat.check("→ The notice does not show", e.slides.first(), async (el) => {
      await expect.poll(() => linesOf(el)).toEqual([`Be thou my vision ${id}`]);
      await expect(e.notice).toHaveCount(0);
    });

    await uat.act("Reload the page", fresh.locator("body"), () => fresh.reload());
    await uat.check("→ The notice still does not show", e.lyrics, async (el) => {
      await expect(el).toHaveValue(`Be thou my vision ${id}`);
      await expect(e.slides.first()).toBeVisible();
      await expect(e.notice).toHaveCount(0);
    });
  } finally {
    await context.close();
  }
});

test("song-chords~search-song-chords", async ({ page, uat }) => {
  const e = editor(page);
  const result = page.getByRole("button", { name: "10,000 Reasons Jonas Myrin, Matt Redman" });

  await signIn(uat);
  await uat.open("/");
  await uat.act(
    'Click New beside the Catalogue, then New Song, search for "10,000 Reasons" in the song search, and pick the result by Jonas Myrin and Matt Redman',
    page.getByRole("button", { name: "New", exact: true }).last(),
    async () => {
      await openNewSong(page);
      await page.getByRole("textbox", { name: "Search for a song" }).fill("10,000 Reasons");
      await page.getByRole("button", { name: "Search", exact: true }).click();
      await result.click();
    },
  );
  await uat.check(
    "→ The lyrics come in with their chords shown above the words in the Chord sheet, with no switch to turn on, and the slides show the lyrics without chords",
    e.sheet,
    async (el) => {
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("10,000 Reasons");
      await expect(e.lyrics).toHaveValue(/Bless the Lord O my soul/);
      await expectChordOver(el, "C", "Lord");
      await expectChordOver(el, "G", "soul");
      await expect(e.chordSwitch).toHaveCount(0);
      await expect(page.getByText("Chords", { exact: true })).toHaveCount(0);
      await expect
        .poll(() => linesOf(e.slides.first()))
        .toEqual(["Bless the Lord O my soul", "O my soul"]);
      const shown = await e.slides.evaluateAll((els) => els.map((s) => s.textContent).join("\n"));
      expect(shown).not.toMatch(/[()]|D\/F#|\bEm\b/);
    },
  );
});
