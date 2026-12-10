import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

const stamp = () => Date.now().toString(36);
const DESKTOP = { width: 1440, height: 900 };

async function makeSong(page, uat, title, lyrics) {
  await uat.open("/", page);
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

const cardOf = (inside) => inside.locator("xpath=ancestor::div[contains(@class,'rounded-3xl')][1]");

async function makeSetWithSong(page, uat, song) {
  await makeSong(page, uat, song, "[Verse 1]\nShare verse one\n\n[Chorus]\nShare chorus one");
  await uat.open("/", page);
  const main = page.getByRole("main");
  await expect(main.getByText(song).first()).toBeVisible({ timeout: 15000 });
  const hrefs = () =>
    main
      .getByRole("link", { name: "Present" })
      .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
  const before = new Set(await hrefs());
  await page.getByRole("button", { name: "New", exact: true }).first().click();
  await expect.poll(async () => (await hrefs()).find((h) => !before.has(h)) ?? "").not.toBe("");
  const present = (await hrefs()).find((h) => !before.has(h));
  await cardOf(main.locator(`a[href="${present}"]`))
    .getByRole("button", { name: "Edit" })
    .click();
  const card = cardOf(main.getByRole("button", { name: "Done", exact: true }));
  await card.getByPlaceholder("Search for an item and add more!").fill(song);
  await card.getByRole("button", { name: `${song} song`, exact: true }).click();
  await expect(card.getByRole("list").getByRole("listitem")).toHaveCount(1);
  await card.getByRole("button", { name: "Done", exact: true }).click();
  await page.waitForLoadState("networkidle");
  return present;
}

async function presentFromHome(page, uat, present) {
  if (new URL(page.url()).pathname !== "/") await uat.open("/");
  await page.getByRole("main").locator(`a[href="${present}"]`).click();
  await page.waitForURL(/\/present/);
  await expect(page.getByRole("button", { name: "End session", exact: true })).toBeVisible({
    timeout: 15000,
  });
}

const dialogOf = (page) => page.getByRole("dialog");
const region = (page, name) => dialogOf(page).getByRole("region", { name, exact: true });

async function readLinks(page) {
  const sheet = region(page, "Sheet link").getByText(/\/sheet\//);
  const projection = region(page, "Projection link").getByText(/\/projection\//);
  await expect(sheet).toBeVisible();
  await expect(projection).toBeVisible();
  return {
    sheet: (await sheet.innerText()).trim(),
    projection: (await projection.innerText()).trim(),
  };
}

async function linksShow(page, copyAndQr = true) {
  for (const name of ["Sheet link", "Projection link"]) {
    const r = region(page, name);
    await expect(r.getByRole("heading", { name, exact: true })).toBeVisible();
    if (copyAndQr) {
      await expect(r.getByRole("button", { name: `Copy ${name}`, exact: true })).toBeVisible();
      await expect(r.getByRole("img", { name: `${name} QR code`, exact: true })).toBeVisible();
    }
  }
  const links = await readLinks(page);
  expect(new URL(links.sheet).pathname).toMatch(/^\/sheet\/[A-Za-z0-9_-]{6,}$/);
  expect(new URL(links.projection).pathname).toMatch(/^\/projection\/[A-Za-z0-9_-]{6,}$/);
  return links;
}

async function nothingToSwitch(page) {
  const d = dialogOf(page);
  for (const name of ["Turn on link", "Turn off link", "New link"]) {
    await expect(d.getByRole("button", { name, exact: true })).toHaveCount(0);
    await expect(d.getByText(name, { exact: true })).toHaveCount(0);
  }
  await expect(d.getByRole("switch")).toHaveCount(0);
  await expect(d.getByRole("checkbox")).toHaveCount(0);
}

async function closeDialog(page) {
  await dialogOf(page).getByRole("button", { name: "Close" }).click();
  await expect(dialogOf(page)).toHaveCount(0);
}

async function signedOutPage(browser, testInfo, size) {
  const use = testInfo.project.use || {};
  const ctx = await browser.newContext({
    baseURL: use.baseURL,
    viewport: size || use.viewport,
    deviceScaleFactor: size ? 1 : use.deviceScaleFactor,
    isMobile: size ? false : use.isMobile,
    hasTouch: size ? false : use.hasTouch,
    userAgent: size ? undefined : use.userAgent,
  });
  return { ctx, page: await ctx.newPage() };
}

async function openProjection(screen, address) {
  await screen.goto(address);
  const notice = screen.getByRole("alertdialog", { name: "Connect a screen" });
  await notice.getByRole("button", { name: "Close" }).click();
  await expect(notice).toHaveCount(0);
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
  if (
    await dialogOf(page)
      .isVisible()
      .catch(() => false)
  )
    await closeDialog(page).catch(() => {});
  const end = page.getByRole("button", { name: "End session", exact: true });
  if (await end.isVisible().catch(() => false)) await endSession(page).catch(() => {});
}

const ENDED = "This link has ended.";
const PROJECTION_ENDED = "This Projection link has ended";

test("share", async ({ page, uat, browser }, testInfo) => {
  test.setTimeout(240000);
  const song = `Share Song ${stamp()}`;
  const main = page.getByRole("main");
  const banner = page.getByRole("banner");
  const contexts = [];
  let present = "";
  let first = null;
  let screen = null;
  let sheet = null;
  try {
    await signIn(uat);
    present = await makeSetWithSong(page, uat, song);
    await uat.open("/");
    const card = cardOf(main.locator(`a[href="${present}"]`));
    await uat.act(
      "On Home, look at the card of a set with one song (made first when there is none)",
      card,
      async (el) => {
        await expect(el.getByRole("listitem")).toHaveCount(1);
      },
    );
    await uat.check(
      "→ The card offers Edit, Present and Export, and no Share, Go live or End session",
      card,
      async (el) => {
        await expect(el.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
        await expect(el.getByRole("link", { name: "Present", exact: true })).toBeVisible();
        await expect(el.getByRole("button", { name: "Export", exact: true })).toBeVisible();
        for (const name of ["Share", "Go live", "End session"]) {
          await expect(el.getByRole("button", { name, exact: true })).toHaveCount(0);
          await expect(el.getByRole("link", { name, exact: true })).toHaveCount(0);
          await expect(el.getByText(name, { exact: true })).toHaveCount(0);
        }
      },
    );

    await uat.act("Click Present on that set", card.getByRole("link", { name: "Present" }), () =>
      presentFromHome(page, uat, present),
    );
    await uat.check(
      "→ Present shows the set's slides, with Share and End session in its top bar",
      main.getByRole("button", { name: /^Share verse one/ }),
      async (el) => {
        await expect(el).toBeVisible();
        await expect(main.getByRole("button", { name: /^Share chorus one/ })).toBeVisible();
        await expect(banner.getByRole("button", { name: "Share", exact: true })).toBeVisible();
        await expect(
          banner.getByRole("button", { name: "End session", exact: true }),
        ).toBeVisible();
      },
    );

    await uat.act("Click Share", banner.getByRole("button", { name: "Share", exact: true }));
    await uat.check(
      "→ The dialog shows a Sheet link and a Projection link, each with its name, a Copy button and a QR code, and nothing to switch on or off (no Turn on link, Turn off link or New link)",
      dialogOf(page),
      async () => {
        first = await linksShow(page);
        await nothingToSwitch(page);
      },
    );

    await uat.act(
      "Close the dialog, then click Share again",
      dialogOf(page).getByRole("button", { name: "Close" }),
      async () => {
        await closeDialog(page);
        await banner.getByRole("button", { name: "Share", exact: true }).click();
      },
    );
    await uat.check("→ The same two links show", dialogOf(page), async () => {
      expect(await linksShow(page)).toEqual(first);
    });

    await uat.act(
      "Click a slide in Present; then open the Projection link in one separate signed-out session and the Sheet link in another",
      page.getByRole("button", { name: /^Share chorus one/, includeHidden: true }),
      async (el) => {
        await closeDialog(page);
        await el.click();
        await page.waitForLoadState("networkidle");
        const a = await signedOutPage(browser, testInfo);
        contexts.push(a.ctx);
        screen = a.page;
        await openProjection(screen, first.projection);
        const b = await signedOutPage(browser, testInfo);
        contexts.push(b.ctx);
        sheet = b.page;
        await sheet.goto(first.sheet);
      },
    );
    await uat.check(
      "→ Both work at once, the Projection page showing the current slide and the Sheet page the whole set with that slide's section marked",
      sheet.locator('[aria-current="true"]'),
      async (el) => {
        await expect(screen.getByText(/share chorus one/i).first()).toBeVisible();
        await expect(screen.getByText(/share verse one/i)).toHaveCount(0);
        const body = sheet.locator("body");
        for (const words of ["Verse 1", "Share verse one", "Chorus", "Share chorus one"])
          await expect(body).toContainText(words, { ignoreCase: true });
        await expect(sheet.locator('[aria-current="true"]')).toHaveCount(1);
        await expect(el).toContainText("Chorus", { ignoreCase: true });
        await expect(el).toContainText("Share chorus one");
        await expect(el).not.toContainText("Share verse one");
      },
    );

    await uat.act(
      "In Present, click End session and confirm",
      banner.getByRole("button", { name: "End session", exact: true }),
      () => endSession(page),
    );
    await uat.check(
      "→ Both pages say the link has ended",
      sheet.getByText(ENDED, { exact: true }),
      async (el) => {
        await expect(el).toBeVisible({ timeout: 15000 });
        await expect(screen.getByText(PROJECTION_ENDED)).toBeVisible({ timeout: 15000 });
      },
    );

    let second = null;
    await uat.act(
      "Click Present on the set again, then Share",
      banner.getByRole("link", { name: "Home" }),
      async (el) => {
        await el.click();
        await page.waitForURL((u) => u.pathname === "/");
        await presentFromHome(page, uat, present);
        await banner.getByRole("button", { name: "Share", exact: true }).click();
      },
    );
    await uat.check(
      "→ Two new links show, different from the first pair, and the old pair still says the link has ended",
      dialogOf(page),
      async () => {
        second = await linksShow(page);
        expect(second.sheet).not.toBe(first.sheet);
        expect(second.projection).not.toBe(first.projection);
        await sheet.reload();
        await expect(sheet.getByText(ENDED, { exact: true })).toBeVisible({ timeout: 15000 });
        await screen.reload();
        const notice = screen.getByRole("alertdialog", { name: "Connect a screen" });
        const ended = screen.getByText(PROJECTION_ENDED);
        await expect(notice.or(ended).first()).toBeVisible({ timeout: 15000 });
        if (await notice.isVisible()) await notice.getByRole("button", { name: "Close" }).click();
        await expect(ended).toBeVisible({ timeout: 15000 });
      },
    );
  } finally {
    await endIfLive(page);
    for (const ctx of contexts) await ctx.close().catch(() => {});
  }
});

test("share~same-links-after-leaving", async ({ page, uat }) => {
  test.setTimeout(150000);
  const song = `Leave Song ${stamp()}`;
  const banner = page.getByRole("banner");
  let first = null;
  try {
    await signIn(uat);
    const present = await makeSetWithSong(page, uat, song);
    await uat.open("/");
    await uat.act(
      "Present a set with one song (made first when there is none), open Share and note both links, then close it",
      page.getByRole("main").locator(`a[href="${present}"]`),
      async () => {
        await presentFromHome(page, uat, present);
        await banner.getByRole("button", { name: "Share", exact: true }).click();
        first = await readLinks(page);
      },
    );
    await uat.check("→ The Sheet link and the Projection link show", dialogOf(page), async () => {
      expect(await linksShow(page, false)).toEqual(first);
    });

    await uat.act(
      "Click Home in Present's top bar, then click Present on the same set and open Share",
      page.getByRole("link", { name: "Home", includeHidden: true }),
      async (el) => {
        await closeDialog(page);
        await el.click();
        await page.waitForURL((u) => u.pathname === "/");
        await presentFromHome(page, uat, present);
        await banner.getByRole("button", { name: "Share", exact: true }).click();
      },
    );
    await uat.check(
      "→ The same two links show, since leaving Present does not end the session",
      dialogOf(page),
      async () => {
        expect(await linksShow(page, false)).toEqual(first);
      },
    );

    await uat.act(
      "Click End session and confirm",
      page.getByRole("button", { name: "End session", exact: true, includeHidden: true }),
      async () => {
        await closeDialog(page);
        await endSession(page);
      },
    );
    await uat.check("→ End session leaves the top bar", banner, async (el) => {
      await expect(el.getByRole("button", { name: "End session", exact: true })).toHaveCount(0);
      await expect(el.getByRole("button", { name: "Output", exact: true })).toBeVisible();
    });
  } finally {
    await endIfLive(page);
  }
});

test("share~phone-share", async ({ page, uat, browser }, testInfo) => {
  test.setTimeout(180000);
  const song = `Phone Share ${stamp()}`;
  const contexts = [];
  let present = "";
  let desk = null;
  const banner = page.getByRole("banner");
  try {
    const d = await signedOutPage(browser, testInfo, DESKTOP);
    contexts.push(d.ctx);
    desk = d.page;
    await signIn(uat, 0, desk);
    present = await makeSetWithSong(desk, uat, song);
    await signIn(uat);

    const titleLink = page.locator(`a[href="${present}"]`).first();
    const row = titleLink.locator("xpath=ancestor::div[.//button[normalize-space()='Present']][1]");
    const card = row.locator("xpath=ancestor::*[.//li][1]");
    await uat.act(
      "On the phone's Home, look at the row of a set with one song in Sets (made first when there is none)",
      page.locator("body"),
      async () => {
        await uat.open("/?tab=gatherings");
        await expect(page.getByRole("heading", { name: "Sets", exact: true })).toBeVisible({
          timeout: 15000,
        });
        await expect(titleLink).toBeAttached({ timeout: 15000 });
        const others = page.getByRole("button", { name: "Other sets" });
        if ((await others.count()) && (await others.getAttribute("aria-expanded")) === "false")
          await others.click();
        await expect(titleLink).toBeVisible({ timeout: 15000 });
        await titleLink.scrollIntoViewIfNeeded();
      },
    );
    await uat.check("→ The row offers Edit and Present, and no Share", row, async (el) => {
      await expect(el.getByRole("link", { name: "Edit", exact: true })).toBeVisible();
      await expect(el.getByRole("button", { name: "Present", exact: true })).toBeVisible();
      await expect(card.getByRole("listitem")).toHaveCount(1);
      await expect(card.getByRole("listitem")).toContainText(song);
      for (const scope of [el, card]) {
        await expect(scope.getByRole("button", { name: "Share", exact: true })).toHaveCount(0);
        await expect(scope.getByRole("link", { name: "Share", exact: true })).toHaveCount(0);
      }
    });

    let screen = null;
    await uat.act(
      "Press Present on that row, then open the Projection link the phone shows in a separate signed-out session as the Screen",
      row.getByRole("button", { name: "Present", exact: true }),
      async (el) => {
        await el.click();
        const shown = page.getByText(/\/projection\//).first();
        await expect(shown).toBeVisible({ timeout: 15000 });
        const link = (await shown.innerText()).trim();
        const s = await signedOutPage(browser, testInfo);
        contexts.push(s.ctx);
        screen = s.page;
        await openProjection(screen, link);
      },
    );
    await uat.check(
      "→ The phone controls the slides and offers Share",
      banner.getByRole("button", { name: "Share", exact: true }),
      async (el) => {
        await expect(el).toBeVisible({ timeout: 15000 });
        await expect(page.getByRole("button", { name: `${song}, slide 1` })).toBeVisible();
        await expect(page.getByRole("button", { name: `${song}, slide 2` })).toBeVisible();
        await expect(page.getByRole("button", { name: "Next slide" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Previous slide" })).toBeAttached();
      },
    );

    await uat.act("Press Share", banner.getByRole("button", { name: "Share", exact: true }));
    await uat.check(
      "→ The Sheet link and the Projection link show, each with Copy and a QR code, and nothing to switch on or off",
      dialogOf(page),
      async () => {
        await linksShow(page);
        await nothingToSwitch(page);
      },
    );
  } finally {
    if (
      await dialogOf(page)
        .isVisible()
        .catch(() => false)
    )
      await closeDialog(page).catch(() => {});
    const end = banner.getByRole("button", { name: "End session", exact: true });
    if (await end.isVisible().catch(() => false)) await endSession(page).catch(() => {});
    else if (desk && present) {
      await desk.goto(present).catch(() => {});
      await expect(desk.getByRole("button", { name: "End session", exact: true }))
        .toBeVisible({ timeout: 15000 })
        .catch(() => {});
      await endIfLive(desk);
    }
    for (const ctx of contexts) await ctx.close().catch(() => {});
  }
});

test("share~old-addresses-ended", async ({ browser, uat }, testInfo) => {
  const { ctx, page: other } = await signedOutPage(browser, testInfo);
  try {
    await uat.act(
      "In a separate signed-out session, open /follow/abc234",
      other.locator("body"),
      () => uat.open("/follow/abc234", other),
    );
    await uat.check("→ A page says the link has ended", other.getByText(ENDED, { exact: true }));
    await uat.act("In the same session, open /g/abc234", other.locator("body"), () =>
      uat.open("/g/abc234", other),
    );
    await uat.check(
      "→ A page says the link has ended",
      other.getByText(ENDED, { exact: true }),
      async (el) => {
        await expect(other).toHaveURL(/\/g\/abc234$/);
        await expect(el).toBeVisible();
      },
    );
  } finally {
    await ctx.close();
  }
});
