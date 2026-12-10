import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

const stamp = () => Date.now().toString(36);

const PINS_SONG = [
  "[Verse 1]",
  "(G)Morning light is (C)breaking",
  "(D)Over hill and (G)sea",
  "(G)Rivers run to (C)meet You",
  "(D)Calling out to (G)me",
  "(G)Every dawn is (C)singing",
  "(D)Mercy new and (G)free",
  "",
  "[Chorus 1]",
  "(C)Holy holy (G)holy",
  "(D)Lord of all the (G)earth",
  "---",
  "(Em)Every voice is (C)singing",
  "(D)Glory to the (G)King",
  "",
  "[Bridge 1]",
  "(Am)Here we stand for(C)ever",
  "(D)Lifting up Your (G)name",
  "(Am)Every heart is (C)open",
  "(D)Calling on Your (G)name",
].join("\n");

const CHORUS_LINES = [
  "Holy holy holy",
  "Lord of all the earth",
  "Every voice is singing",
  "Glory to the King",
];

async function atComputerSize(browser, uat, testInfo) {
  const use = testInfo.project.use || {};
  const ctx = await browser.newContext({
    baseURL: use.baseURL,
    viewport: { width: 1440, height: 900 },
  });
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

async function openSheet(presenter, reader) {
  await presenter.getByRole("button", { name: "Share", exact: true }).click();
  const region = presenter
    .getByRole("dialog")
    .getByRole("region", { name: "Sheet link", exact: true });
  const link = (await region.getByText(/\/sheet\//).textContent()).trim();
  expect(new URL(link).pathname).toMatch(/^\/sheet\/[A-Za-z0-9_-]{6,}$/);
  await presenter.keyboard.press("Escape");
  await expect(presenter.getByRole("dialog")).toHaveCount(0);
  await reader.goto(link);
  await expect(reader.getByRole("button", { name: /^Pin / }).first()).toBeVisible();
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

const wordsIn = (area) =>
  area.evaluate((root) => {
    const copy = root.cloneNode(true);
    copy.querySelectorAll("span.inline-block > span:first-child").forEach((c) => c.remove());
    return [...copy.querySelectorAll("p")]
      .map((p) => p.textContent.replace(/\s+/g, " ").trim())
      .join("\n");
  });

const repeat = (pattern, times) => Array.from({ length: times }, () => pattern).flat();

const boxOf = async (locator) => {
  const b = await locator.boundingBox();
  return (
    b && { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }
  );
};

function sheetOf(reader) {
  const pinButton = (label) => reader.getByRole("button", { name: `Pin ${label}`, exact: true });
  const panel = (label) => reader.getByRole("region", { name: `Pinned ${label}`, exact: true });
  const panels = reader.getByRole("region", { name: /^Pinned / });
  const scroller = reader
    .getByRole("button", { name: /^Pin / })
    .first()
    .locator("xpath=ancestor::div[contains(@class,'overflow-y-auto')][1]");
  const block = (label) =>
    pinButton(label).locator("xpath=ancestor::div[contains(@class,'space-y')][1]");
  const settings = reader.getByRole("button", { name: "Settings" });
  const flipChords = async () => {
    const chordSwitch = reader.getByRole("switch", { name: "Show chords" });
    await settings.click();
    await chordSwitch.click();
    await settings.click();
    await expect(chordSwitch).toHaveCount(0);
  };
  const takesWholeScreen = async () => {
    await expect(panels).toHaveCount(0);
    const width = reader.viewportSize().width;
    await expect.poll(async () => (await boxOf(scroller)).w).toBe(width);
  };
  const fillsPinnedArea = async (label) => {
    const area = await boxOf(panel(label).locator("xpath=.."));
    const own = await boxOf(panel(label));
    expect(Math.abs(own.h - area.h)).toBeLessThanOrEqual(2);
    expect(Math.abs(own.w - area.w)).toBeLessThanOrEqual(2);
  };
  return {
    pinButton,
    panel,
    panels,
    scroller,
    block,
    settings,
    flipChords,
    takesWholeScreen,
    fillsPinnedArea,
  };
}

test("sheet-pins", async ({ page, uat, browser }, testInfo) => {
  test.setTimeout(240000);
  const id = stamp();
  const song = `Pins Song ${id}`;
  const second = `Pins Second ${id}`;
  const reader = page;
  const s = sheetOf(reader);
  const vp = reader.viewportSize();
  const upright = vp.width < 640 && vp.height > vp.width;
  let ctx = null;
  let presenter = null;
  try {
    ({ ctx, page: presenter } = await atComputerSize(browser, uat, testInfo));

    await uat.act(
      "In a signed-in session at computer size, present a set holding a song with chords and the sections Verse 1, Chorus 1 and Bridge 1, then a second song (both made first when there are none), open Share, and open the Sheet link in a separate signed-out session on this device",
      presenter.locator("body"),
      async () => {
        await makeSong(presenter, song, PINS_SONG);
        await makeSong(
          presenter,
          second,
          "[Verse 1]\n(A)Second song line one\n\n[Chorus 1]\n(D)Second song chorus",
        );
        await presentNewSet(presenter, [song, second]);
        await openSheet(presenter, reader);
      },
    );
    await uat.check(
      "→ Each section label on the sheet has a pin icon, nothing is pinned, and the sheet takes the whole screen",
      s.scroller,
      async () => {
        await expect(reader.getByRole("button", { name: song, exact: true })).toBeVisible();
        for (const label of ["Verse 1", "Chorus 1", "Bridge 1"]) {
          await expect(s.pinButton(label)).toBeVisible();
          await expect(s.pinButton(label)).toHaveAttribute("aria-pressed", "false");
        }
        await s.takesWholeScreen();
      },
    );

    await uat.act("Press the pin icon on Chorus 1", s.pinButton("Chorus 1"));
    await uat.check(
      "→ A pinned panel shows the whole of Chorus 1 (every slide of it), taking the whole pinned area; on a computer or a phone held sideways it sits to the right of the sheet",
      s.panel("Chorus 1"),
      async (el) => {
        await expect(el).toBeVisible();
        await expect(s.panels).toHaveCount(1);
        const words = await wordsIn(el);
        for (const line of CHORUS_LINES) expect(words).toContain(line);
        expect(words).not.toContain("Morning light");
        await s.fillsPinnedArea("Chorus 1");
        if (!upright) {
          const sheet = await boxOf(s.scroller);
          const own = await boxOf(el);
          expect(own.x).toBeGreaterThanOrEqual(sheet.x + sheet.w - 1);
        }
      },
    );

    await uat.act("Press the pin icon on Bridge 1", s.pinButton("Bridge 1"));
    await uat.check(
      "→ Two pinned panels show, Chorus 1 and Bridge 1, one above the other",
      s.panels,
      async () => {
        await expect(s.panels).toHaveCount(2);
        await expect(s.panel("Chorus 1")).toBeVisible();
        await expect(s.panel("Bridge 1")).toBeVisible();
        const top = await boxOf(s.panel("Chorus 1"));
        const bottom = await boxOf(s.panel("Bridge 1"));
        expect(top.y + top.h).toBeLessThanOrEqual(bottom.y + 1);
        expect(Math.abs(top.x - bottom.x)).toBeLessThanOrEqual(1);
      },
    );

    await uat.act("Press the pin icon on Verse 1", s.pinButton("Verse 1"));
    await uat.check(
      "→ Verse 1 replaces Chorus 1, the one pinned first; Bridge 1 stays, and there are still two panels",
      s.panels,
      async () => {
        await expect(s.panels).toHaveCount(2);
        await expect(s.panel("Chorus 1")).toHaveCount(0);
        await expect(s.panel("Verse 1")).toBeVisible();
        await expect(s.panel("Bridge 1")).toBeVisible();
        await expect(s.pinButton("Chorus 1")).toHaveAttribute("aria-pressed", "false");
        await expect(s.pinButton("Verse 1")).toHaveAttribute("aria-pressed", "true");
        await expect(s.pinButton("Bridge 1")).toHaveAttribute("aria-pressed", "true");
      },
    );

    await uat.act(
      "Change the key on the sheet",
      reader.getByRole("button", { name: "G", exact: true }),
      async (el) => {
        await el.click();
        await reader.getByRole("menuitem", { name: "A", exact: true }).click();
      },
    );
    await uat.check(
      "→ The pinned panels follow, with the same key as the sheet",
      s.panels,
      async () => {
        await expect(reader.getByRole("button", { name: "A", exact: true })).toBeVisible();
        const verse = repeat(["A", "D", "E", "A"], 3);
        const bridge = repeat(["Bm", "D", "E", "A"], 2);
        await expect.poll(() => chordsIn(s.block("Verse 1"))).toEqual(verse);
        await expect.poll(() => chordsIn(s.panel("Verse 1"))).toEqual(verse);
        await expect.poll(() => chordsIn(s.block("Bridge 1"))).toEqual(bridge);
        await expect.poll(() => chordsIn(s.panel("Bridge 1"))).toEqual(bridge);
      },
    );

    const moved = {};
    await uat.act("Scroll the sheet down and back", s.scroller, async (el) => {
      moved.before = [await boxOf(s.panel("Bridge 1")), await boxOf(s.panel("Verse 1"))];
      await el.evaluate((e) => e.scrollTo({ top: e.scrollHeight }));
      await expect.poll(() => el.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
      moved.scrolled = await el.evaluate((e) => e.scrollTop);
      moved.during = [await boxOf(s.panel("Bridge 1")), await boxOf(s.panel("Verse 1"))];
      await el.evaluate((e) => e.scrollTo({ top: 0 }));
      await expect.poll(() => el.evaluate((e) => e.scrollTop)).toBe(0);
    });
    await uat.check("→ The pinned panels do not move", s.panels, async () => {
      expect(moved.scrolled).toBeGreaterThan(0);
      const after = [await boxOf(s.panel("Bridge 1")), await boxOf(s.panel("Verse 1"))];
      expect(moved.during).toEqual(moved.before);
      expect(after).toEqual(moved.before);
    });

    await uat.act("Hide chords on the sheet", s.settings, () => s.flipChords());
    await uat.check("→ The pinned panels follow, with chords hidden", s.panels, async () => {
      await expect.poll(() => chordsIn(s.panel("Verse 1"))).toEqual([]);
      await expect.poll(() => chordsIn(s.panel("Bridge 1"))).toEqual([]);
      await expect.poll(() => chordsIn(s.scroller)).toEqual([]);
      await expect(s.panel("Verse 1")).toContainText("Morning light is breaking");
      await expect(s.panel("Bridge 1")).toContainText("Here we stand forever");
    });

    await uat.act("Reload the page", reader.locator("body"), () => reader.reload());
    await uat.check("→ Verse 1 and Bridge 1 are still pinned", s.panels, async () => {
      await expect(s.panel("Verse 1")).toBeVisible();
      await expect(s.panel("Bridge 1")).toBeVisible();
      await expect(s.panels).toHaveCount(2);
      await expect(s.pinButton("Verse 1")).toHaveAttribute("aria-pressed", "true");
      await expect(s.pinButton("Bridge 1")).toHaveAttribute("aria-pressed", "true");
    });

    await uat.act(
      "Press the unpin control on the Verse 1 panel",
      s.panel("Verse 1").getByRole("button", { name: "Unpin Verse 1" }),
    );
    await uat.check(
      "→ That panel goes, and Bridge 1 takes the whole pinned area",
      s.panel("Bridge 1"),
      async () => {
        await expect(s.panel("Verse 1")).toHaveCount(0);
        await expect(s.panels).toHaveCount(1);
        await expect(s.pinButton("Verse 1")).toHaveAttribute("aria-pressed", "false");
        await s.fillsPinnedArea("Bridge 1");
      },
    );

    await uat.act("Press the pin icon on Bridge 1's label in the sheet", s.pinButton("Bridge 1"));
    await uat.check(
      "→ Bridge 1 unpins, and the sheet takes the whole screen again",
      s.scroller,
      async () => {
        await expect(s.pinButton("Bridge 1")).toHaveAttribute("aria-pressed", "false");
        await s.takesWholeScreen();
      },
    );
  } finally {
    await endIfLive(presenter);
    if (ctx) await ctx.close().catch(() => {});
  }
});

test("sheet-pins~per-song", async ({ page, uat, browser }, testInfo) => {
  test.setTimeout(240000);
  const id = stamp();
  const first = `Pins First ${id}`;
  const second = `Pins Other ${id}`;
  const reader = page;
  const s = sheetOf(reader);
  let ctx = null;
  let presenter = null;
  try {
    ({ ctx, page: presenter } = await atComputerSize(browser, uat, testInfo));

    await uat.act(
      "In a signed-in session at computer size, present a set holding two songs with labelled sections (made first when there are none), open its Sheet link in a separate signed-out session on this device, and pin one section of the first song",
      presenter.locator("body"),
      async () => {
        await makeSong(
          presenter,
          first,
          "[Verse 1]\n(G)First song verse\n\n[Chorus 1]\n(C)First song chorus",
        );
        await makeSong(
          presenter,
          second,
          "[Verse 1]\n(A)Other song verse\n\n[Chorus 1]\n(D)Other song chorus",
        );
        await presentNewSet(presenter, [first, second]);
        await openSheet(presenter, reader);
        await expect(reader.getByText("First song verse")).toBeVisible();
        await s.pinButton("Chorus 1").click();
      },
    );
    await uat.check("→ The first song shows its pinned panel", s.panel("Chorus 1"), async (el) => {
      await expect(el).toBeVisible();
      await expect(el).toContainText("First song chorus");
      await expect(s.panels).toHaveCount(1);
    });

    await uat.act(
      "Go to the second song on the sheet",
      reader.getByRole("button", { name: second, exact: true }),
    );
    await uat.check("→ No section of the second song is pinned", s.scroller, async (el) => {
      await expect(el).toContainText("Other song verse");
      await expect(el).not.toContainText("First song");
      await expect(s.panels).toHaveCount(0);
      await expect(s.pinButton("Verse 1")).toHaveAttribute("aria-pressed", "false");
      await expect(s.pinButton("Chorus 1")).toHaveAttribute("aria-pressed", "false");
    });

    await uat.act(
      "Go back to the first song",
      reader.getByRole("button", { name: first, exact: true }),
    );
    await uat.check("→ Its pinned panel is there again", s.panel("Chorus 1"), async (el) => {
      await expect(el).toBeVisible();
      await expect(el).toContainText("First song chorus");
      await expect(s.panels).toHaveCount(1);
      await expect(s.pinButton("Chorus 1")).toHaveAttribute("aria-pressed", "true");
    });
  } finally {
    await endIfLive(presenter);
    if (ctx) await ctx.close().catch(() => {});
  }
});

test("sheet-pins~phone-upright", async ({ page, uat, browser }, testInfo) => {
  test.setTimeout(240000);
  const id = stamp();
  const song = `Pins Long ${id}`;
  const chorus = Array.from({ length: 10 }, (_, n) =>
    n % 2 ? `(D)Long chorus line ${n + 1} to the (G)King` : `(C)Long chorus line ${n + 1} (G)holy`,
  );
  const lyrics = [
    "[Verse 1]",
    "(G)Short verse line (C)one",
    "(D)Short verse line (G)two",
    "",
    "[Chorus 1]",
    ...chorus,
    "",
    "[Bridge 1]",
    "(Am)Short bridge line (C)one",
    "(D)Short bridge line (G)two",
  ].join("\n");
  const reader = page;
  const s = sheetOf(reader);
  const vp = reader.viewportSize();
  let ctx = null;
  let presenter = null;
  try {
    ({ ctx, page: presenter } = await atComputerSize(browser, uat, testInfo));

    await uat.act(
      "In a signed-in session at computer size, present a set holding a song with three labelled sections, one of them at least eight lines long (made first when there is none), and open its Sheet link in a separate signed-out session on a phone held upright",
      presenter.locator("body"),
      async () => {
        expect(vp.height).toBeGreaterThan(vp.width);
        await makeSong(presenter, song, lyrics);
        await presentNewSet(presenter, [song]);
        await openSheet(presenter, reader);
      },
    );
    await uat.check("→ The sheet takes the whole screen", s.scroller, async () => {
      await expect(s.pinButton("Chorus 1")).toBeVisible();
      await s.takesWholeScreen();
    });

    await uat.act("Pin the long section and one other", s.pinButton("Chorus 1"), async (el) => {
      await el.click();
      await s.pinButton("Verse 1").click();
    });
    const area = s.panel("Chorus 1").locator("xpath=..");
    await uat.check(
      "→ The two pinned panels sit at the top, one above the other, taking at most half the screen",
      area,
      async (el) => {
        await expect(s.panels).toHaveCount(2);
        await expect(s.panel("Verse 1")).toBeVisible();
        const box = await boxOf(el);
        const sheet = await boxOf(s.scroller);
        const top = await boxOf(s.panel("Chorus 1"));
        const bottom = await boxOf(s.panel("Verse 1"));
        expect(box.y + box.h).toBeLessThanOrEqual(sheet.y + 1);
        expect(box.h).toBeLessThanOrEqual(vp.height / 2);
        expect(box.w).toBe(vp.width);
        expect(top.y + top.h).toBeLessThanOrEqual(bottom.y + 1);
      },
    );

    const moved = {};
    await uat.act("Scroll the sheet", s.scroller, async (el) => {
      moved.before = [await boxOf(s.panel("Chorus 1")), await boxOf(s.panel("Verse 1"))];
      await el.evaluate((e) => e.scrollTo({ top: e.scrollHeight }));
      await expect.poll(() => el.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
    });
    await uat.check(
      "→ The pinned panels stay put while the sheet scrolls under them",
      s.scroller,
      async (el) => {
        expect(await el.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
        await expect(el.locator("p").last()).toBeInViewport();
        const after = [await boxOf(s.panel("Chorus 1")), await boxOf(s.panel("Verse 1"))];
        expect(after).toEqual(moved.before);
        const box = await boxOf(area);
        const sheet = await boxOf(el);
        expect(sheet.y).toBeGreaterThanOrEqual(box.y + box.h - 1);
      },
    );

    const inner = s.panel("Chorus 1").locator("div.overflow-y-auto");
    await uat.act("Scroll inside the long section's panel", inner, async (el) => {
      moved.panel = await boxOf(s.panel("Chorus 1"));
      moved.sheet = await s.scroller.evaluate((e) => e.scrollTop);
      await el.evaluate((e) => e.scrollTo({ top: e.scrollHeight }));
    });
    await uat.check("→ The long section scrolls inside its panel", inner, async (el) => {
      expect(await el.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
      await expect.poll(() => el.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
      await expect(el.locator("p").last()).toBeInViewport();
      await expect(el.locator("p").last()).toContainText("line 10");
      await expect(el.locator("p").first()).not.toBeInViewport();
      expect(await boxOf(s.panel("Chorus 1"))).toEqual(moved.panel);
      expect(await s.scroller.evaluate((e) => e.scrollTop)).toBe(moved.sheet);
    });
  } finally {
    await endIfLive(presenter);
    if (ctx) await ctx.close().catch(() => {});
  }
});

test("sheet-pins~not-in-present", async ({ page, uat }) => {
  test.setTimeout(180000);
  const song = `Pins Preview ${stamp()}`;
  const main = page.getByRole("main");
  const toggle = page.getByRole("switch", { name: "Toggle mobile preview" });
  try {
    await signIn(uat);
    await uat.act(
      "Present a set holding a song with labelled sections (made first when there is none) and switch on the mobile preview in Present's top bar",
      page.locator("body"),
      async () => {
        await makeSong(
          page,
          song,
          "[Verse 1]\n(G)Preview verse line\n\n[Chorus 1]\n(C)Preview chorus line\n\n[Bridge 1]\n(D)Preview bridge line",
        );
        await presentNewSet(page, [song]);
        await toggle.click();
        await expect(toggle).toBeChecked();
      },
    );
    await uat.check(
      "→ The section labels have no pin icon",
      main.locator("p", { hasText: /^Verse 1$/ }),
      async () => {
        for (const label of ["Verse 1", "Chorus 1", "Bridge 1"]) {
          await expect(main.locator("p", { hasText: new RegExp(`^${label}$`) })).toBeVisible();
        }
        await expect(main.getByText("Preview chorus line")).toBeVisible();
        await expect(page.getByRole("button", { name: /^(Pin|Unpin) / })).toHaveCount(0);
        await expect(main.locator("svg.lucide-pin")).toHaveCount(0);
      },
    );
  } finally {
    if (await toggle.isChecked().catch(() => false)) await toggle.click().catch(() => {});
    await endIfLive(page);
  }
});
