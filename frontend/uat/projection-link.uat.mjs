import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

const stamp = () => Date.now().toString(36);
const photo = new URL("../../e2e/photo.png", import.meta.url).pathname;

async function newItem(page, uat, kind, title) {
  await uat.open("/", page);
  await page.getByRole("button", { name: "New", exact: true }).last().click();
  await page.getByRole("menuitem", { name: kind }).click();
  await page.waitForURL(/\/set\//);
  await page.getByRole("heading", { level: 1 }).click();
  const name = page.getByRole("banner").getByRole("textbox").first();
  await name.fill(title);
  await name.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

async function makeSong(page, uat, title, lyrics) {
  await newItem(page, uat, "New Song", title);
  await page.getByRole("textbox", { name: /^Paste lyrics here/ }).fill(lyrics);
  await page.waitForLoadState("networkidle");
}

async function makePicture(page, uat, title) {
  await newItem(page, uat, "New Media", title);
  await page.locator('input[type="file"]').first().setInputFiles(photo);
  await expect(page.locator('[style*="?e="]').first()).toBeAttached({ timeout: 20000 });
  await page.waitForLoadState("networkidle");
}

async function presentNewSet(page, uat, items) {
  const main = page.getByRole("main");
  const cardOf = (inside) =>
    inside.locator("xpath=ancestor::div[contains(@class,'rounded-3xl')][1]");
  await uat.open("/", page);
  await expect(main.getByText(items[0][0]).first()).toBeVisible({ timeout: 15000 });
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
  for (const [title, kind] of items) {
    await search.fill(title);
    await card.getByRole("button", { name: `${title} ${kind}`, exact: true }).click();
  }
  await expect(card.getByRole("list").getByRole("listitem")).toHaveCount(items.length);
  await card.getByRole("button", { name: "Done", exact: true }).click();
  await main.locator(`a[href="${present}"]`).click();
  await page.waitForURL(/\/present/);
  await expect(page.getByRole("button", { name: "End session", exact: true })).toBeVisible({
    timeout: 15000,
  });
}

async function copyProjectionLink(page) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const region = page
    .getByRole("dialog")
    .getByRole("region", { name: "Projection link", exact: true });
  await region.getByRole("button", { name: "Copy Projection link" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toMatch(/^https?:\/\//);
  return { region, link: await page.evaluate(() => navigator.clipboard.readText()) };
}

async function openSignedOut(browser, testInfo, address) {
  const use = testInfo.project.use || {};
  const ctx = await browser.newContext({
    viewport: use.viewport,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
    userAgent: use.userAgent,
  });
  const screen = await ctx.newPage();
  await screen.goto(address);
  return { ctx, screen };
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
  const end = page.getByRole("button", { name: "End session", exact: true });
  if (await end.isVisible().catch(() => false)) await endSession(page).catch(() => {});
}

const seen = (locator) =>
  locator.evaluate((el) => {
    let o = 1;
    for (let n = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
    return o;
  });

const showsOnly = async (screen, words, absent) => {
  await expect(screen.locator("body")).toContainText(words, { ignoreCase: true });
  const text = await screen.locator("body").innerText();
  for (const a of absent) expect(text).not.toMatch(a);
  await expect(screen.getByRole("button")).toHaveCount(0);
};

test("projection-link", async ({ page, uat, browser }, testInfo) => {
  test.setTimeout(180000);
  const id = stamp();
  const song = `Projection Song ${id}`;
  const picture = `Projection Picture ${id}`;
  let link = "";
  let ctx = null;
  try {
    await signIn(uat);
    await uat.act(
      "Present a set holding a song and a media item with a picture (made first from e2e/photo.png when there is none), open Share and copy the Projection link",
      page.locator("body"),
      async () => {
        await makeSong(
          page,
          uat,
          song,
          "[Verse 1]\n(G)Morning light is breaking\n\n[Chorus 1]\n(C)Holy holy holy",
        );
        await makePicture(page, uat, picture);
        await presentNewSet(page, uat, [
          [song, "song"],
          [picture, "media"],
        ]);
        ({ link } = await copyProjectionLink(page));
      },
    );
    const region = page
      .getByRole("dialog")
      .getByRole("region", { name: "Projection link", exact: true });
    await uat.check(
      "→ The Projection link shows, its address ending in /projection/ and a code",
      region,
      async (el) => {
        expect(new URL(link).pathname).toMatch(/^\/projection\/[A-Za-z0-9_-]{6,}$/);
        await expect(el).toContainText(link);
      },
    );

    let screen = null;
    await uat.act(
      "Click the song's first slide; then, in a separate signed-out session, open the Projection link after the other pages have loaded",
      page.getByRole("button", { name: /^Morning light is breaking/, includeHidden: true }),
      async (el) => {
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await el.click();
        await page.waitForLoadState("networkidle");
        ({ ctx, screen } = await openSignedOut(browser, testInfo, link));
      },
    );
    await uat.check(
      "→ It opens straight on the current slide, lyrics only, with no chords, no controls and no box over it, and does not go full screen",
      screen.getByText(/morning light is breaking/i),
      async () => {
        await showsOnly(screen, "Morning light is breaking", [/\b[GC]\b/, /Verse 1/i]);
        await expect(screen.getByRole("alertdialog")).toHaveCount(0);
        expect(await screen.evaluate(() => document.fullscreenElement)).toBeNull();
      },
    );

    const pictureSection = page.locator('section[id^="set-section-"]').filter({ hasText: picture });
    await uat.act(
      "Move to the picture slide in Present",
      pictureSection.getByRole("button", { name: "1", exact: true }),
    );
    const shown = screen.locator('[style*="/api/media/files/"]');
    await uat.check("→ The Projection page follows and the picture loads", shown, async () => {
      await expect(shown.first()).toBeVisible();
      await expect.poll(() => seen(shown.first())).toBe(1);
      const before = screen.getByText(/morning light/i);
      await expect.poll(async () => ((await before.count()) ? seen(before.first()) : 0)).toBe(0);
      const loaded = await shown.first().evaluate(
        (el) =>
          new Promise((resolve) => {
            const src = getComputedStyle(el).backgroundImage.replace(/^url\("?|"?\)$/g, "");
            const img = new Image();
            img.onload = () => resolve(img.naturalWidth > 0);
            img.onerror = () => resolve(false);
            img.src = src;
          }),
      );
      expect(loaded).toBe(true);
    });

    await uat.act(
      "In Present, click End session and confirm",
      page.getByRole("button", { name: "End session", exact: true }),
      () => endSession(page),
    );
    await uat.check(
      "→ The Projection page says the link has ended",
      screen.getByText("This Projection link has ended"),
      (el) => expect(el).toBeVisible({ timeout: 15000 }),
    );
  } finally {
    await endIfLive(page);
    if (ctx) await ctx.close().catch(() => {});
  }
});

test("projection-link~screen-address", async ({ page, uat, browser }, testInfo) => {
  test.setTimeout(150000);
  const id = stamp();
  const song = `Screen Song ${id}`;
  let link = "";
  let ctx = null;
  try {
    await signIn(uat);
    await uat.act(
      "Present a set with one song (made first when there is none), click its first slide, open Share and copy the Projection link",
      page.locator("body"),
      async () => {
        await makeSong(
          page,
          uat,
          song,
          "[Verse 1]\nStill the river runs\n\n[Chorus 1]\nQuiet night",
        );
        await presentNewSet(page, uat, [[song, "song"]]);
        await page.getByRole("button", { name: /^Still the river runs/ }).click();
        await page.waitForLoadState("networkidle");
        ({ link } = await copyProjectionLink(page));
      },
    );
    const region = page
      .getByRole("dialog")
      .getByRole("region", { name: "Projection link", exact: true });
    await uat.check("→ The Projection link shows", region, async (el) => {
      expect(new URL(link).pathname).toMatch(/^\/projection\/[A-Za-z0-9_-]{6,}$/);
      await expect(el).toContainText(link);
    });

    let screen = null;
    const old = link.replace("/projection/", "/screen/");
    await uat.act(
      "In a separate signed-out session, open that address with /projection/ changed to /screen/",
      region,
      async () => {
        await page.keyboard.press("Escape");
        ({ ctx, screen } = await openSignedOut(browser, testInfo, old));
      },
    );
    await uat.check(
      "→ It shows the same current slide as the Projection link",
      screen.getByText(/still the river runs/i),
      async () => {
        await showsOnly(screen, "Still the river runs", [/Quiet night/i]);
        const same = await ctx.newPage();
        await same.goto(link);
        await expect(same.locator("body")).toContainText("Still the river runs", {
          ignoreCase: true,
        });
        await same.close();
      },
    );

    await uat.act(
      "In Present, click End session and confirm",
      page.getByRole("button", { name: "End session", exact: true }),
      () => endSession(page),
    );
    await uat.check(
      "→ The /screen/ page says the link has ended",
      screen.getByText("This Projection link has ended"),
      (el) => expect(el).toBeVisible({ timeout: 15000 }),
    );
  } finally {
    await endIfLive(page);
    if (ctx) await ctx.close().catch(() => {});
  }
});

test("projection-link~phone-menu", async ({ page: phone, uat, browser }, testInfo) => {
  test.setTimeout(180000);
  const id = stamp();
  const song = `Menu Song ${id}`;
  const use = testInfo.project.use || {};
  const deskCtx = await browser.newContext({
    baseURL: use.baseURL,
    viewport: { width: 1440, height: 900 },
  });
  const desk = await deskCtx.newPage();
  await signIn(uat, 0, desk);
  const menu = phone.getByRole("button", { name: "Menu", exact: true });
  const tap = () => phone.touchscreen.tap(195, 600);
  try {
    await uat.act(
      "In a signed-in session at computer size, present a set with one song of at least two slides (made first when there is none) and click its first slide; then on the phone, signed out, open the Projection link",
      phone.locator("body"),
      async () => {
        await makeSong(desk, uat, song, "[Verse 1]\nRiver of mercy\n\n[Chorus 1]\nOcean of grace");
        await presentNewSet(desk, uat, [[song, "song"]]);
        await desk.getByRole("button", { name: /^River of mercy/ }).click();
        await desk.waitForLoadState("networkidle");
        const { link } = await copyProjectionLink(desk);
        await desk.keyboard.press("Escape");
        await phone.goto(link);
      },
    );
    await uat.check(
      "→ The phone shows only the current slide, with no box and no buttons",
      phone.getByText(/river of mercy/i),
      async (el) => {
        await expect(el).toBeVisible({ timeout: 15000 });
        await expect(phone.getByRole("alertdialog")).toHaveCount(0);
        await expect(phone.getByRole("button")).toHaveCount(0);
      },
    );

    await uat.act("Tap the screen", phone.locator("body"), () => tap());
    await uat.check("→ A three-bar menu button shows at the top left", menu, async (el) => {
      await expect(el).toBeVisible();
      const box = await el.boundingBox();
      expect(box.x).toBeLessThan(80);
      expect(box.y).toBeLessThan(80);
    });

    await uat.act("Wait 3 seconds without touching the phone", phone.locator("body"), () =>
      expect(menu).toHaveCount(0, { timeout: 5000 }),
    );
    await uat.check("→ The menu button is gone", phone.locator("body"), () =>
      expect(menu).toHaveCount(0),
    );

    await uat.act("Tap the screen, then press the menu button", phone.locator("body"), async () => {
      await tap();
      await menu.click();
    });
    await uat.check(
      "→ The menu lists Remote and Sheet",
      phone.getByRole("button", { name: "Sheet", exact: true }),
      async (el) => {
        await expect(el).toBeVisible();
        await expect(phone.getByRole("button", { name: "Remote", exact: true })).toBeVisible();
        await expect(phone.getByRole("button", { name: "Home", exact: true })).toHaveCount(0);
      },
    );

    await uat.act("Press Sheet", phone.getByRole("button", { name: "Sheet", exact: true }));
    await uat.check(
      "→ The phone shows the whole set with its section labels, the current slide marked",
      phone.getByRole("button", { name: "Pin Verse 1" }),
      async (el) => {
        await expect(el).toBeVisible({ timeout: 15000 });
        await expect(phone).toHaveURL(/\/sheet\//);
        await expect(phone.getByText("Ocean of grace")).toBeVisible();
        await expect(phone.locator('[aria-current="true"]').first()).toContainText(
          "River of mercy",
        );
      },
    );
  } finally {
    await endIfLive(desk);
    await deskCtx.close().catch(() => {});
  }
});
