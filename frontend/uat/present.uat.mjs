import { test, expect } from "./uat-fixture.mjs";
import { COMPUTER, signIn } from "./sign-in.mjs";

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

async function presentTwoSongs(page, uat) {
  const id = Date.now().toString(36);
  const a = `Present A ${id}`;
  const b = `Present B ${id}`;
  await makeSong(page, uat, a, "Alpha one\n---\nAlpha two");
  await makeSong(page, uat, b, "Bravo one\n---\nBravo two");
  await uat.open("/", page);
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

test("present~qr-sign-in-remote", async ({ page: phone, uat, browser }, testInfo) => {
  test.setTimeout(240000);
  const use = testInfo.project.use || {};
  const deskCtx = await browser.newContext({
    baseURL: use.baseURL,
    ...COMPUTER,
  });
  const desk = await deskCtx.newPage();
  const who = await signIn(uat, 0, desk);
  let joinPath = "";
  try {
    const signInToControl = phone.getByRole("link", { name: "Sign in to control", exact: true });
    await uat.act(
      "In a signed-in session at computer size, present a set with two songs of at least two slides each (made first when there is none), then on the phone, signed out, open the address in the QR code under Control from your phone",
      phone.locator("body"),
      async () => {
        const presentLink = await presentTwoSongs(desk, uat);
        await presentLink.click();
        await desk.waitForURL(/\/present/);
        const qr = desk.getByRole("img", {
          name: "QR code to control from your phone",
          exact: true,
        });
        await expect(qr).toBeVisible({ timeout: 20000 });
        joinPath = new URL(await qr.getAttribute("data-join-url")).pathname;
        await phone.goto(joinPath);
      },
    );
    await uat.check(
      "→ The phone shows the set's first song with a small Sign in to control",
      signInToControl,
      async (el) => {
        await expect(el).toBeVisible({ timeout: 20000 });
        await expect(phone.getByText("Alpha one").first()).toBeVisible();
      },
    );

    await uat.act(
      "Tap Sign in to control and sign in as the same person",
      signInToControl,
      async (el) => {
        await el.click();
        await phone.waitForURL(/\/login\?next=/);
        const person = phone.getByRole("button", { name: who, exact: true });
        if (await person.isVisible({ timeout: 10000 }).catch(() => false)) {
          await person.click();
        } else {
          await signIn(uat, 0, phone);
          await phone.goto(joinPath);
        }
      },
    );
    const slideTwo = phone.getByRole("button", { name: /^Present A .+, slide 2$/ });
    await uat.check(
      "→ The phone lands in the remote for that set, connected, with its slides, End session and a three-bar menu button at the top left in place of the Back arrow, without choosing the set or tapping Remote",
      slideTwo,
      async (el) => {
        await expect(el).toBeVisible({ timeout: 20000 });
        await expect(phone).toHaveURL(/\/\?tab=present$/);
        await expect(phone.getByRole("button", { name: "End session", exact: true })).toBeVisible();
        await expect(phone.getByRole("button", { name: /Remote/ })).toHaveCount(0);
        await expect(phone.getByRole("link", { name: "Back", exact: true })).toHaveCount(0);
        const menu = await phone.getByRole("button", { name: "Menu", exact: true }).boundingBox();
        expect(menu.x).toBeLessThan(80);
        expect(menu.y).toBeLessThan(80);
      },
    );

    await uat.act("Tap the second slide on the phone", slideTwo);
    await uat.check("→ Present on the computer moves to that slide", preview(desk), async (el) => {
      await expect(el).toContainText("Alpha two", { timeout: 15000 });
    });
  } finally {
    await endSession(desk).catch(() => {});
    await deskCtx.close();
  }
});

test("present~give-up-control", async ({ page: phone, uat, browser }, testInfo) => {
  test.setTimeout(240000);
  const use = testInfo.project.use || {};
  const deskCtx = await browser.newContext({
    baseURL: use.baseURL,
    ...COMPUTER,
  });
  const desk = await deskCtx.newPage();
  await signIn(uat, 0, desk);
  const otherCtx = await browser.newContext({
    baseURL: use.baseURL,
    viewport: use.viewport,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
    userAgent: use.userAgent,
  });
  const other = await otherCtx.newPage();
  const menu = phone.getByRole("button", { name: "Menu", exact: true });
  let joinPath = "";
  try {
    await uat.act(
      "In a signed-in session at computer size, present a set with two songs of at least two slides each (made first when there is none); then on the phone, signed in as the same person, open the address in the QR code under Control from your phone",
      phone.locator("body"),
      async () => {
        const presentLink = await presentTwoSongs(desk, uat);
        await presentLink.click();
        await desk.waitForURL(/\/present/);
        const qr = desk.getByRole("img", {
          name: "QR code to control from your phone",
          exact: true,
        });
        await expect(qr).toBeVisible({ timeout: 20000 });
        joinPath = new URL(await qr.getAttribute("data-join-url")).pathname;
        await signIn(uat, 0, phone);
        await phone.goto(joinPath);
      },
    );
    await uat.check(
      "→ The phone shows the remote for that set",
      phone.getByRole("button", { name: /^Present A .+, slide 2$/ }),
      async (el) => {
        await expect(el).toBeVisible({ timeout: 20000 });
        await expect(phone.getByRole("button", { name: "End session", exact: true })).toBeVisible();
      },
    );

    await uat.act("Press the three-bar menu button at the top left", menu);
    await uat.check(
      "→ The menu lists Screen, Sheet and Home",
      phone.getByRole("button", { name: "Screen", exact: true }),
      async (el) => {
        await expect(el).toBeVisible();
        await expect(phone.getByRole("button", { name: "Sheet", exact: true })).toBeVisible();
        await expect(phone.getByRole("button", { name: "Home", exact: true })).toBeVisible();
      },
    );

    await uat.act("Press Screen", phone.getByRole("button", { name: "Screen", exact: true }));
    await uat.check("→ The phone shows only the current slide", phone.locator("body"), async () => {
      await expect(phone).toHaveURL(/\/projection\//);
      await expect(phone.getByRole("button")).toHaveCount(0);
    });

    const otherSlide = other.getByRole("button", { name: /^Present A .+, slide 2$/ });
    await uat.act(
      "On a second phone, signed in as the same person, open the same QR code address",
      phone.locator("body"),
      async () => {
        await signIn(uat, 0, other);
        await other.goto(joinPath);
      },
    );
    await uat.check(
      "→ The second phone lands in the remote and controls without being asked to take control",
      otherSlide,
      async (el) => {
        await expect(el).toBeVisible({ timeout: 20000 });
        await expect(other.getByRole("button", { name: "Take control", exact: true })).toHaveCount(
          0,
        );
        await expect(other.getByRole("button", { name: "End session", exact: true })).toBeVisible();
      },
    );

    await uat.act("Tap the second slide on the second phone", otherSlide);
    await uat.check("→ Present on the computer moves to that slide", preview(desk), async (el) => {
      await expect(el).toContainText("Alpha two", { timeout: 15000 });
    });

    await uat.act(
      "On the first phone, tap the screen, press the menu button, then Remote",
      phone.locator("body"),
      async () => {
        await phone.touchscreen.tap(195, 600);
        await menu.click();
        await phone.getByRole("button", { name: "Remote", exact: true }).click();
      },
    );
    await uat.check(
      "→ The first phone asks whether to take control or just watch",
      phone.getByRole("button", { name: "Just watch", exact: true }),
      async (el) => {
        await expect(el).toBeVisible({ timeout: 20000 });
        await expect(
          phone.getByRole("button", { name: "Take control", exact: true }),
        ).toBeVisible();
      },
    );
  } finally {
    await endSession(desk).catch(() => {});
    await otherCtx.close().catch(() => {});
    await deskCtx.close();
  }
});

const IPAD_UA =
  "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

async function deskPresenting(browser, use, uat) {
  const deskCtx = await browser.newContext({
    baseURL: use.baseURL,
    ...COMPUTER,
  });
  const desk = await deskCtx.newPage();
  await signIn(uat, 0, desk);
  const presentLink = await presentTwoSongs(desk, uat);
  await presentLink.click();
  await desk.waitForURL(/\/present/);
  const qr = desk.getByRole("img", { name: "QR code to control from your phone", exact: true });
  await expect(qr).toBeVisible({ timeout: 20000 });
  const joinPath = new URL(await qr.getAttribute("data-join-url")).pathname;
  return { deskCtx, desk, joinPath };
}

async function projectionPath(desk) {
  await desk.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await desk.getByRole("banner").getByRole("button", { name: "Share", exact: true }).click();
  await desk
    .getByRole("dialog")
    .getByRole("region", { name: "Projection link", exact: true })
    .getByRole("button", { name: "Copy Projection link" })
    .click();
  await expect
    .poll(() => desk.evaluate(() => navigator.clipboard.readText()))
    .toMatch(/\/projection\//);
  const link = await desk.evaluate(() => navigator.clipboard.readText());
  await desk.keyboard.press("Escape");
  return new URL(link).pathname;
}

async function phoneContext(browser, use, overrides = {}) {
  const ctx = await browser.newContext({
    baseURL: use.baseURL,
    viewport: use.viewport,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
    userAgent: use.userAgent,
    ...overrides,
  });
  return { ctx, page: await ctx.newPage() };
}

async function screenToRemote(page, x, y) {
  await expect(page.locator("body")).toContainText("Alpha", { timeout: 20000 });
  await page.waitForTimeout(500);
  await page.touchscreen.tap(x, y);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Remote", exact: true }).click();
}

test("present~sideways-remote", async ({ page: phone, uat, browser }, testInfo) => {
  test.setTimeout(240000);
  const use = testInfo.project.use || {};
  let desk;
  let deskCtx;
  let other;
  const menu = phone.getByRole("button", { name: "Menu", exact: true });
  let joinPath = "";
  try {
    await uat.act(
      "In a signed-in session at computer size, present a set with two songs of at least two slides each (made first when there is none) and open Share to copy the Projection link; then on the phone held sideways, signed in as the same person, open the Projection link, tap the screen, press the three-bar menu button at the top left, then Remote",
      phone.locator("body"),
      async () => {
        ({ deskCtx, desk, joinPath } = await deskPresenting(browser, use, uat));
        await slide(desk, "Alpha one").click();
        const projection = await projectionPath(desk);
        await signIn(uat, 0, phone);
        await phone.goto(projection);
        await screenToRemote(phone, 420, 200);
      },
    );
    await uat.check(
      "→ The phone shows Present for that set with the three-bar menu button at the top left in place of Home, and asks nothing about another computer",
      menu,
      async (el) => {
        await expect(phone).toHaveURL(/\/present\?/, { timeout: 20000 });
        await expect(el).toBeVisible();
        await expect(phone.getByRole("link", { name: "Home", exact: true })).toHaveCount(0);
        await expect(
          phone.getByRole("banner").getByRole("button", { name: "End session" }),
        ).toBeVisible({ timeout: 20000 });
        await expect(phone.getByRole("button", { name: "Take control", exact: true })).toHaveCount(
          0,
        );
        await expect(phone.locator("body")).not.toContainText("another computer");
      },
    );

    await uat.act("Tap the second slide of the first song on the phone", slide(phone, "Alpha two"));
    await uat.check(
      "→ Present on the computer moves to that slide, and the computer shows no question and no message that another device took control",
      preview(desk),
      async (el) => {
        await expect(el).toContainText("Alpha two", { timeout: 15000 });
        await expect(desk.getByRole("button", { name: "Take control", exact: true })).toHaveCount(
          0,
        );
        await expect(desk.locator("body")).not.toContainText("took control");
      },
    );

    await uat.act("Press the menu button on the phone, then Screen", menu, async (el) => {
      await el.click();
      await phone.getByRole("button", { name: "Screen", exact: true }).click();
    });
    await uat.check(
      "→ The phone shows only the current slide",
      phone.locator("body"),
      async (el) => {
        await expect(phone).toHaveURL(/\/projection\//);
        await expect(el).toContainText("Alpha two", { timeout: 15000 });
        await expect(phone.getByRole("button")).toHaveCount(0);
      },
    );

    other = await phoneContext(browser, use, { viewport: { width: 390, height: 844 } });
    const otherSlide = other.page.getByRole("button", { name: /^Present A .+, slide 2$/ });
    await uat.act(
      "On a second phone held upright, signed in as the same person, open the address in the QR code under Control from your phone",
      phone.locator("body"),
      async () => {
        await signIn(uat, 0, other.page);
        await other.page.goto(joinPath);
      },
    );
    await uat.check(
      "→ The second phone lands in the remote and controls without being asked to take control",
      otherSlide,
      async (el) => {
        await expect(el).toBeVisible({ timeout: 20000 });
        await expect(
          other.page.getByRole("button", { name: "Take control", exact: true }),
        ).toHaveCount(0);
      },
    );
  } finally {
    if (desk) await endSession(desk).catch(() => {});
    await other?.ctx.close().catch(() => {});
    await deskCtx?.close();
  }
});

test("present~tablet-remote", async ({ page: phone, uat, browser }, testInfo) => {
  test.setTimeout(240000);
  const use = testInfo.project.use || {};
  let desk;
  let deskCtx;
  let tablet;
  let joinPath = "";
  try {
    await uat.act(
      "In a signed-in session at computer size, present a set with two songs of at least two slides each (made first when there is none) and open Share to copy the Projection link; then on a tablet (an iPad), signed in as the same person, open the Projection link, tap the screen, press the three-bar menu button at the top left, then Remote",
      phone.locator("body"),
      async () => {
        ({ deskCtx, desk, joinPath } = await deskPresenting(browser, use, uat));
        await slide(desk, "Alpha one").click();
        const projection = await projectionPath(desk);
        tablet = await phoneContext(browser, use, {
          viewport: { width: 820, height: 1180 },
          userAgent: IPAD_UA,
        });
        await signIn(uat, 0, tablet.page);
        await tablet.page.goto(projection);
        await screenToRemote(tablet.page, 410, 800);
      },
    );
    const tabletMenu = () => tablet.page.getByRole("button", { name: "Menu", exact: true });
    await uat.check(
      "→ The tablet shows Present for that set with the three-bar menu button at the top left in place of Home",
      tablet.page.locator("body"),
      async () => {
        await expect(tablet.page).toHaveURL(/\/present\?/, { timeout: 20000 });
        await expect(tabletMenu()).toBeVisible();
        await expect(tablet.page.getByRole("link", { name: "Home", exact: true })).toHaveCount(0);
        await expect(
          tablet.page.getByRole("banner").getByRole("button", { name: "End session" }),
        ).toBeVisible({ timeout: 20000 });
      },
    );

    await uat.act("Press the menu button on the tablet", tablet.page.locator("body"), async () => {
      await tabletMenu().click();
    });
    await uat.check(
      "→ The menu lists Screen, Sheet and Home",
      tablet.page.locator("body"),
      async () => {
        for (const name of ["Screen", "Sheet", "Home"]) {
          await expect(tablet.page.getByRole("button", { name, exact: true })).toBeVisible();
        }
      },
    );

    await uat.act("Press Screen", tablet.page.locator("body"), async () => {
      await tablet.page.getByRole("button", { name: "Screen", exact: true }).click();
    });
    await uat.check(
      "→ The tablet shows only the current slide",
      tablet.page.locator("body"),
      async () => {
        await expect(tablet.page).toHaveURL(/\/projection\//);
        await expect(tablet.page.getByRole("button")).toHaveCount(0);
      },
    );

    const phoneSlide = phone.getByRole("button", { name: /^Present A .+, slide 2$/ });
    await uat.act(
      "On the phone, signed in as the same person, open the address in the QR code under Control from your phone",
      phone.locator("body"),
      async () => {
        await signIn(uat, 0, phone);
        await phone.goto(joinPath);
      },
    );
    await uat.check(
      "→ The phone lands in the remote and controls without being asked to take control",
      phoneSlide,
      async (el) => {
        await expect(el).toBeVisible({ timeout: 20000 });
        await expect(phone.getByRole("button", { name: "Take control", exact: true })).toHaveCount(
          0,
        );
      },
    );

    await uat.act("Tap the second slide on the phone", phoneSlide);
    await uat.check("→ Present on the computer moves to that slide", preview(desk), async (el) => {
      await expect(el).toContainText("Alpha two", { timeout: 15000 });
    });

    await uat.act(
      "On the tablet, tap the screen, press the menu button, then Remote",
      tablet.page.locator("body"),
      async () => {
        await screenToRemote(tablet.page, 410, 800);
      },
    );
    await uat.check(
      "→ The tablet asks whether to take control or just watch",
      tablet.page.locator("body"),
      async () => {
        await expect(
          tablet.page.getByRole("button", { name: "Just watch", exact: true }),
        ).toBeVisible({
          timeout: 20000,
        });
        await expect(
          tablet.page.getByRole("button", { name: "Take control", exact: true }),
        ).toBeVisible();
      },
    );
  } finally {
    if (desk) await endSession(desk).catch(() => {});
    await tablet?.ctx.close().catch(() => {});
    await deskCtx?.close();
  }
});

test("present~disconnect", async ({ page: phone, uat, browser }, testInfo) => {
  test.setTimeout(240000);
  const use = testInfo.project.use || {};
  let desk;
  let deskCtx;
  let other;
  let joinPath = "";
  const phoneSlide = phone.getByRole("button", { name: /^Present A .+, slide 2$/ });
  try {
    await uat.act(
      "In a signed-in session at computer size, present a set with two songs of at least two slides each (made first when there is none); then on the phone, signed in as the same person, open the address in the QR code under Control from your phone",
      phone.locator("body"),
      async () => {
        ({ deskCtx, desk, joinPath } = await deskPresenting(browser, use, uat));
        await signIn(uat, 0, phone);
        await phone.goto(joinPath);
      },
    );
    await uat.check("→ The phone shows the remote for that set", phoneSlide, async (el) => {
      await expect(el).toBeVisible({ timeout: 20000 });
    });

    await uat.act(
      "Press Settings at the bottom of the remote, then Disconnect, then Disconnect again in the question",
      phone.getByRole("button", { name: "Settings", exact: true }).last(),
      async (el) => {
        await el.click();
        await phone.getByRole("button", { name: "Disconnect", exact: true }).first().click();
        await phone
          .getByRole("alertdialog")
          .getByRole("button", { name: "Disconnect", exact: true })
          .click();
      },
    );
    await uat.check(
      "→ The phone no longer shows the slides and offers Remote again",
      phone.locator("body"),
      async (el) => {
        await expect(phoneSlide).toHaveCount(0, { timeout: 15000 });
        await expect(el).toContainText("Remote", { ignoreCase: true });
      },
    );

    other = await phoneContext(browser, use);
    const otherSlide = other.page.getByRole("button", { name: /^Present A .+, slide 2$/ });
    await uat.act(
      "On a second phone, signed in as the same person, open the same QR code address",
      phone.locator("body"),
      async () => {
        await signIn(uat, 0, other.page);
        await other.page.goto(joinPath);
      },
    );
    await uat.check(
      "→ The second phone lands in the remote and controls without being asked to take control",
      otherSlide,
      async (el) => {
        await expect(el).toBeVisible({ timeout: 20000 });
        await expect(
          other.page.getByRole("button", { name: "Take control", exact: true }),
        ).toHaveCount(0);
      },
    );
  } finally {
    if (desk) await endSession(desk).catch(() => {});
    await other?.ctx.close().catch(() => {});
    await deskCtx?.close();
  }
});
