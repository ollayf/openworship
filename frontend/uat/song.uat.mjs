import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

const stamp = () => Date.now().toString(36);

const editor = (page) => ({
  lyrics: page.getByRole("textbox", { name: /^Paste lyrics here/ }),
  slides: page.locator('div[style*="aspect-ratio: 1920 / 1080"]'),
  title: page.getByRole("heading", { level: 1 }),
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
}

const linesOf = (slide) =>
  slide.locator('div[style*="pre-line"]').evaluateAll((els) => els.map((e) => e.textContent));

test("song", async ({ page, uat }) => {
  const id = stamp();
  const title = `UAT Song ${id}`;
  const renamed = `UAT Song renamed ${id}`;
  const verse = ["Verse line one", "Verse line two"];
  const chorus = ["Chorus line one", "Chorus line two"];
  const { lyrics, slides, title: heading } = editor(page);
  const showsSections = async () => {
    await expect(slides).toHaveCount(2);
    await expect.poll(() => linesOf(slides.nth(0))).toEqual(verse);
    await expect.poll(() => linesOf(slides.nth(1))).toEqual(chorus);
    await expect(page.getByText("Verse 1", { exact: true })).toBeVisible();
    await expect(page.getByText("Chorus 1", { exact: true })).toBeVisible();
  };

  await signIn(uat);
  await uat.open("/");
  await uat.act(
    "Click New beside the Catalogue, then New Song",
    page.getByRole("button", { name: "New", exact: true }).last(),
    () => openNewSong(page),
  );
  await uat.check("→ The song editor opens", lyrics, async (el) => {
    await expect(heading).toHaveText("New Song");
    await expect(el).toBeVisible();
    await expect(el).toHaveValue("");
  });

  await uat.act("Type a title, then two sections with two lines each", heading, async () => {
    await rename(page, title);
    await expect(heading).toHaveText(title);
    await lyrics.fill(`[Verse 1]\n${verse.join("\n")}\n\n[Chorus 1]\n${chorus.join("\n")}`);
  });
  await uat.check("→ The sections appear as slides", slides.first(), showsSections);

  await uat.act("Rename the song", heading, () => rename(page, renamed));
  await uat.check("→ The new name shows in the editor", heading, async (el) => {
    await expect(el).toHaveText(renamed);
  });

  await uat.act("Reload the page", page.locator("body"), () => page.reload());
  await uat.check(
    "→ The song, its sections and its new name are still there",
    slides.first(),
    async () => {
      await expect(heading).toHaveText(renamed);
      await expect(lyrics).toHaveValue(/\[Verse 1\][\s\S]*\[Chorus 1\]/);
      await showsSections();
    },
  );
});

test("song~long-line", async ({ page, uat }) => {
  const line = `Oh how the grace of God ${stamp()} carries us through every storm and every valley we walk, lifting our eyes to the hills where our help comes from, singing his praise all our days amen hallelujah`;
  const { lyrics, slides } = editor(page);

  await signIn(uat);
  await uat.open("/");
  await uat.act(
    "Open a new song and type one line of about 200 characters",
    page.getByRole("button", { name: "New", exact: true }).last(),
    async () => {
      await openNewSong(page);
      await lyrics.fill(line);
    },
  );
  await uat.check(
    "→ The slide shows the whole line, smaller or wrapped, nothing cut off",
    slides.first(),
    async (el) => {
      expect(line.length).toBeGreaterThanOrEqual(190);
      await expect(slides).toHaveCount(1);
      await expect.poll(() => linesOf(el)).toEqual([line]);
      const fit = await el.evaluate((slide) => {
        const text = slide.querySelector('div[style*="pre-line"]');
        const frame = slide.getBoundingClientRect();
        const box = text.getBoundingClientRect();
        const css = getComputedStyle(text);
        const lineHeight = parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.2;
        return {
          inside:
            box.left >= frame.left - 1 &&
            box.right <= frame.right + 1 &&
            box.top >= frame.top - 1 &&
            box.bottom <= frame.bottom + 1,
          wrapped: text.offsetHeight > lineHeight * 1.5,
          fontSize: parseFloat(css.fontSize),
        };
      });
      expect(fit.inside).toBe(true);
      expect(fit.wrapped || fit.fontSize < 60).toBe(true);
    },
  );
});
