import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

const stamp = () => Date.now().toString(36);

const editor = (page) => {
  const fewer = page.getByRole("button", { name: "Fewer lines per slide" });
  return {
    lyrics: page.getByRole("textbox", { name: /^Paste lyrics here/ }),
    slides: page.locator('div[style*="aspect-ratio: 1920 / 1080"]'),
    sheet: page.getByRole("button", { name: /the chord sheet$/ }).locator("xpath=.."),
    fewer,
    more: page.getByRole("button", { name: "More lines per slide" }),
    perSlide: fewer.locator("xpath=..").getByRole("textbox"),
  };
};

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

const allSlides = (slides) =>
  slides.evaluateAll((els) =>
    els.map((s) => [...s.querySelectorAll('div[style*="pre-line"]')].map((e) => e.textContent)),
  );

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

async function stepTo(e, target) {
  for (let i = 0; i < 12; i++) {
    const now = Number(await e.perSlide.inputValue());
    if (now === target) return;
    await (now > target ? e.fewer : e.more).click();
    await expect(e.perSlide).not.toHaveValue(String(now));
  }
  await expect(e.perSlide).toHaveValue(String(target));
}

const slideLook = (slides) =>
  slides.first().evaluate((slide) => {
    const line = slide.querySelector('div[style*="pre-line"]');
    const css = getComputedStyle(line);
    const frame = slide.getBoundingClientRect();
    const box = line.getBoundingClientRect();
    return {
      serif: /serif\s*$/i.test(css.fontFamily) && !/sans-serif\s*$/i.test(css.fontFamily),
      caps: css.textTransform === "uppercase",
      top: (box.top - frame.top) / frame.height < 0.25,
    };
  });

test("song-tools", async ({ page, uat }) => {
  const lines = [
    "Morning has broken",
    "Like the first morning",
    "Blackbird has spoken",
    "Like the first bird",
  ];
  const e = editor(page);
  const pairs = [lines.slice(0, 2), lines.slice(2)];
  const twoPerSlide = async () => {
    await expect.poll(() => allSlides(e.slides)).toEqual(pairs);
  };
  const lookApplied = async () => {
    await expect.poll(() => slideLook(e.slides)).toEqual({ serif: true, caps: true, top: true });
  };
  const textLines = async () =>
    (await e.lyrics.inputValue())
      .split("\n")
      .filter((l) => l.trim() && !/^\[.*\]$/.test(l.trim()) && l.trim() !== "---")
      .filter((l) => !/^\s*[A-G][#b]?\S*(\s+[A-G][#b]?\S*)*\s*$/.test(l));
  let tableLines = [];

  await signIn(uat);
  await uat.open("/");
  await uat.act(
    "Open a song with four lines in one section (make one when there is none), and type a chord in round brackets just before a word, such as (G)Morning",
    page.getByRole("button", { name: "New", exact: true }).last(),
    async () => {
      await openNewSong(page);
      await rename(page, `UAT Tools ${stamp()}`);
      await e.lyrics.fill(`[Verse 1]\n${lines.join("\n")}`);
      await expect.poll(() => linesOf(e.slides.first())).toEqual(lines);
      await e.lyrics.click();
      await page.keyboard.press("Meta+ArrowUp");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.type("(G)");
    },
  );
  await uat.check(
    "→ The chord shows above its word in the Chord sheet, and the slides show the lyrics without chords",
    e.sheet,
    async (el) => {
      await expectChordOver(el, "G", "Morning");
      await expect.poll(() => allSlides(e.slides)).toEqual([lines]);
    },
  );

  await uat.act(
    "Switch chords to numbers, then to letters",
    page.getByRole("button", { name: "numbers", exact: true }),
    async (el) => {
      await el.click();
      await expectChordOver(e.sheet, "1", "Morning");
      await page.getByRole("button", { name: "letters", exact: true }).click();
    },
  );
  await uat.check(
    "→ The Chord sheet shows the chord as a number, then as a letter again",
    e.sheet,
    async (el) => {
      await expectChordOver(el, "G", "Morning");
      await expect(el).toContainText("Key of G");
    },
  );

  await uat.act(
    "Press Fewer lines per slide until it reads 1, then More lines per slide until it reads 2",
    e.fewer,
    async () => {
      await stepTo(e, 1);
      await expect(e.slides).toHaveCount(4);
      await stepTo(e, 2);
    },
  );
  await uat.check("→ Each slide holds two lines", e.slides.first(), twoPerSlide);

  await uat.act(
    "Switch between table view and text view",
    page.getByRole("button", { name: "Switch to table" }),
    async (el) => {
      await el.click();
      const rows = page.locator("[data-lyric-row] textarea");
      await expect(rows).toHaveCount(4);
      tableLines = await rows.evaluateAll((els) => els.map((t) => t.value));
      await expect(page.locator("[data-chord-strip]").first().getByRole("button")).toHaveText("G");
      await expect(page.getByRole("button", { name: "Remove slide break" })).toHaveCount(1);
      await page.getByRole("button", { name: "Switch to text" }).click();
    },
  );
  await uat.check("→ Both views show the same lines", e.lyrics, async (el) => {
    expect(tableLines).toEqual(lines);
    await expect.poll(textLines).toEqual(tableLines);
    await expect(el).toHaveValue(/Like the first morning\n---\nBlackbird has spoken/);
  });

  await uat.act(
    "Choose the serif template, capitals, and text at the top",
    page.getByRole("button", { name: /the song template$/ }),
    async (el) => {
      if ((await el.getAttribute("aria-label")) === "Show the song template") await el.click();
      await page.getByRole("button", { name: "Sans", exact: true }).click();
      await page.getByRole("button", { name: "Mixed Case", exact: true }).click();
      await page.getByRole("button", { name: "Centre", exact: true }).click();
      await expect
        .poll(() => slideLook(e.slides))
        .toEqual({ serif: false, caps: false, top: false });
      await page.getByRole("button", { name: "Serif", exact: true }).click();
      await page.getByRole("button", { name: "All Caps", exact: true }).click();
      await page.getByRole("button", { name: "Top", exact: true }).click();
    },
  );
  await uat.check(
    "→ The slides change to serif capitals at the top",
    e.slides.first(),
    lookApplied,
  );

  await uat.act("Reload the page", page.locator("body"), () => page.reload());
  await uat.check("→ Every choice above is still applied", e.sheet, async (el) => {
    await expectChordOver(el, "G", "Morning");
    await expect(page.getByRole("button", { name: "letters", exact: true })).toBeVisible();
    await expect(e.perSlide).toHaveValue("2");
    await twoPerSlide();
    await expect(page.getByRole("button", { name: "Switch to table" })).toBeVisible();
    await expect.poll(textLines).toEqual(lines);
    await lookApplied();
  });
});

test("song-tools~call-and-response", async ({ page, uat }) => {
  const e = editor(page);
  const first = "The Lord be with you";
  const second = "And also with you";
  const weightOf = (text) =>
    e.slides
      .first()
      .getByText(text, { exact: true })
      .evaluate((el) => Number(getComputedStyle(el).fontWeight));

  await signIn(uat);
  await uat.open("/");
  await uat.act(
    "Open a new song and turn on call and response, then give two lines different roles",
    page.getByRole("button", { name: "New", exact: true }).last(),
    async () => {
      await openNewSong(page);
      await page.getByRole("banner").getByRole("button", { name: "Standard" }).click();
      await page.getByRole("menuitem", { name: "Call and Response" }).click();
      await page.getByRole("button", { name: "Line", exact: true }).click();
      await page.keyboard.type(first);
      await page.getByRole("button", { name: "Line", exact: true }).click();
      await page.keyboard.type(second);
      const roles = page.getByRole("button", { name: /^Reader: / });
      await expect(roles).toHaveCount(2);
      await expect(roles.nth(0)).toHaveAccessibleName("Reader: Leader");
      await roles.nth(1).click();
      await expect(roles.nth(1)).not.toHaveAccessibleName("Reader: Leader");
    },
  );
  await uat.check("→ The slides show the two roles differently", e.slides.first(), async () => {
    await expect.poll(() => linesOf(e.slides.first())).toEqual([first, second]);
    await expect
      .poll(async () => (await weightOf(second)) - (await weightOf(first)))
      .toBeGreaterThan(0);
  });
});

test("song-tools~multi-language", async ({ page, uat }) => {
  const e = editor(page);
  const english = `Amazing grace how sweet the sound ${stamp()}`;
  const spanish = "Sublime gracia del Señor";

  await signIn(uat);
  await uat.open("/");
  await uat.act(
    "Open a new song, add a second language, and type a line in it under the first",
    page.getByRole("button", { name: "New", exact: true }).last(),
    async () => {
      await openNewSong(page);
      await e.lyrics.fill(english);
      await page.getByRole("banner").getByRole("button", { name: "Standard" }).click();
      await page.getByRole("menuitem", { name: "Multi-Language" }).click();
      await page
        .getByRole("dialog", { name: "What language is this song currently in?" })
        .getByRole("button", { name: "EN English" })
        .click();
      await page.getByRole("button", { name: "Language", exact: true }).click();
      await page.getByRole("button", { name: "ES Spanish" }).click();
      await expect(page.getByRole("button", { name: /^Remove Spanish column/ })).toBeVisible();
      await page.getByRole("textbox").filter({ hasText: english }).click();
      await page.keyboard.press("Tab");
      await page.keyboard.type(spanish);
    },
  );
  await uat.check("→ The slides show both languages", e.slides.first(), async (el) => {
    await expect.poll(() => linesOf(el)).toEqual([english, spanish]);
    await expect(el.locator('[lang="en"]')).toHaveText(english);
    await expect(el.locator('[lang="es"]')).toHaveText(spanish);
  });
});

test("song-tools~pasted-lyrics-divided", async ({ page, uat }) => {
  const e = editor(page);
  const id = stamp();
  const pasted = [`Line one ${id}`, "Line two", "Line three", "Line four"];

  await signIn(uat);
  await uat.open("/");
  await uat.act(
    "Click New beside the Catalogue, then New Song, and press Fewer or More lines per slide until it reads 2",
    page.getByRole("button", { name: "New", exact: true }).last(),
    async () => {
      await openNewSong(page);
      await expect(e.lyrics).toBeVisible();
      await stepTo(e, 2);
    },
  );
  await uat.check("→ Lines per slide reads 2", e.perSlide, async (el) => {
    await expect(el).toHaveValue("2");
  });

  await uat.act(
    'Paste four plain lines with no chords and no blank lines into the lyrics, such as "Line one", "Line two", "Line three", "Line four"',
    e.lyrics,
    async (el) => {
      await el.click();
      await el.evaluate((box, text) => {
        const data = new DataTransfer();
        data.setData("text/plain", text);
        box.dispatchEvent(
          new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
        );
      }, pasted.join("\n"));
    },
  );
  await uat.check(
    "→ The four lines become two slides of two lines each",
    e.slides.first(),
    async () => {
      await expect.poll(() => allSlides(e.slides)).toEqual([pasted.slice(0, 2), pasted.slice(2)]);
      await expect(e.lyrics).toHaveValue(
        pasted.slice(0, 2).join("\n") + "\n---\n" + pasted.slice(2).join("\n"),
      );
    },
  );
});
