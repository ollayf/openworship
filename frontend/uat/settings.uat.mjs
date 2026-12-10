import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

const BLACK = "rgb(0, 0, 0)";
const WHITE = "rgb(255, 255, 255)";
const FONTS = { Sans: /^system-ui/, Serif: /Times New Roman/, Mono: /Courier New/ };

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

test("settings", async ({ page, uat }) => {
  const id = Date.now().toString(36);
  const song = `Look ${id}`;
  const lyric = `Look line ${id}`;
  const main = page.getByRole("main");
  const cardOf = (inside) =>
    inside.locator("xpath=ancestor::div[contains(@class,'rounded-3xl')][1]");
  const slide = main.locator('div[style*="aspect-ratio: 1920 / 1080"]').filter({ hasText: lyric });
  const line = slide.getByText(lyric);
  const fadeBox = page
    .getByRole("button", { name: "Shorter slide fade" })
    .locator("xpath=..")
    .getByRole("textbox");
  const dissolve = page
    .getByText("Output preview", { exact: true })
    .locator("xpath=..")
    .locator('div[style*="z-index: 2"]');
  const html = page.locator("html");
  const css = (loc, prop) => loc.evaluate((e, p) => getComputedStyle(e)[p], prop);
  const openCard = async (name) => {
    const show = page.getByRole("button", { name: `Show the ${name}` });
    if (await show.isVisible()) await show.click();
  };
  let present = "";
  const was = {};
  const now = {};
  const looks = async () => {
    await expect(slide).toHaveCSS("background-color", now.bg === "Black" ? BLACK : WHITE);
    await expect(line).toHaveCSS("font-family", FONTS[now.font]);
    await expect(line).toHaveCSS(
      "text-transform",
      now.textCase === "All Caps" ? "uppercase" : "none",
    );
    await expect(fadeBox).toHaveValue(now.fade);
    await expect(dissolve).toHaveAttribute(
      "style",
      new RegExp(`transition: opacity ${Math.round(Number(now.fade) * 1000)}ms`),
    );
  };

  await signIn(uat);
  try {
    await uat.act(
      "Open a set in the presenter and, in its sidebar, change the background, the song template and the fade",
      page.locator("body"),
      async () => {
        await makeSong(page, uat, song, `[Verse 1]\n${lyric}`);
        await uat.open("/");
        await expect(main.getByText(song).first()).toBeVisible();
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
        const card = cardOf(main.getByRole("button", { name: "Done", exact: true }));
        await card.getByPlaceholder("Search for an item and add more!").fill(song);
        await card.getByRole("button", { name: `${song} song` }).click();
        await card.getByRole("button", { name: "Done", exact: true }).click();
        await main.locator(`a[href="${present}"]`).click();
        await page.waitForURL(/\/present/);
        await expect(line).toBeVisible();
        await page.waitForLoadState("networkidle");

        const family = await css(line, "fontFamily");
        was.bg = (await css(slide, "backgroundColor")) === BLACK ? "Black" : "White";
        was.font = Object.keys(FONTS).find((f) => FONTS[f].test(family)) ?? "Sans";
        was.textCase =
          (await css(line, "textTransform")) === "uppercase" ? "All Caps" : "Mixed Case";
        was.fade = await fadeBox.inputValue();
        now.bg = was.bg === "Black" ? "White" : "Black";
        now.font = was.font === "Serif" ? "Sans" : "Serif";
        now.textCase = was.textCase === "All Caps" ? "Mixed Case" : "All Caps";
        const longer = Number(was.fade) < 4.8;
        now.fade = (Number(was.fade) + (longer ? 0.2 : -0.2)).toFixed(1);

        await openCard("background");
        await page.getByRole("button", { name: now.bg, exact: true }).click();
        await openCard("song template");
        await page.getByRole("button", { name: now.font, exact: true }).click();
        await page.getByRole("button", { name: now.textCase, exact: true }).click();
        const step = page.getByRole("button", {
          name: longer ? "Longer slide fade" : "Shorter slide fade",
        });
        await step.click();
        await step.click();
      },
    );
    await uat.check("→ Each change shows on the slides straight away", slide, looks);

    await uat.act(
      "Open Settings and switch between light and dark",
      page.getByRole("link", { name: "Home" }),
      async (el) => {
        now.dark = !(await html.evaluate((e) => e.classList.contains("dark")));
        await el.click();
        await page.waitForURL((u) => u.pathname === "/");
        await page.getByRole("banner").getByRole("button", { name: "Settings" }).click();
        await page
          .getByRole("dialog", { name: "Account Settings" })
          .getByRole("switch", { name: /Switch to (dark|light) mode/ })
          .click();
      },
    );
    await uat.check(
      "→ The app switches theme",
      page.getByRole("dialog", { name: "Account Settings" }),
      async (el) => {
        if (now.dark) await expect(html).toHaveClass(/(^|\s)dark(\s|$)/);
        else await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/);
        await expect(
          el.getByRole("switch", {
            name: now.dark ? "Switch to light mode" : "Switch to dark mode",
          }),
        ).toHaveAttribute("aria-checked", String(now.dark));
      },
    );

    await uat.act("Reload the page", page.locator("body"), async () => {
      await page.waitForLoadState("networkidle");
      await page.reload();
      await main.locator(`a[href="${present}"]`).click();
      await page.waitForURL(/\/present/);
    });
    await uat.check("→ Every change is still applied", slide, async () => {
      if (now.dark) await expect(html).toHaveClass(/(^|\s)dark(\s|$)/);
      else await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/);
      await looks();
    });
  } finally {
    await (async () => {
      if (!page.url().includes("/present") && present) {
        await uat.open(present);
        await page.waitForURL(/\/present/);
      }
      if (was.bg) {
        const saved = page.waitForResponse(
          (r) => r.request().method() === "PATCH" && /settings/.test(r.url()),
        );
        await openCard("background");
        await page.getByRole("button", { name: was.bg, exact: true }).click();
        await openCard("song template");
        await page.getByRole("button", { name: was.font, exact: true }).click();
        await page.getByRole("button", { name: was.textCase, exact: true }).click();
        const back = page.getByRole("button", {
          name: Number(now.fade) > Number(was.fade) ? "Shorter slide fade" : "Longer slide fade",
        });
        await back.click();
        await back.click();
        await expect(fadeBox).toHaveValue(was.fade);
        await saved;
      }
      const end = page.getByRole("banner").getByRole("button", { name: "End session" });
      if (await end.isVisible()) {
        await end.click();
        await page
          .getByRole("alertdialog", { name: "End the session?" })
          .getByRole("button", { name: "End session" })
          .click();
        await expect(end).toHaveCount(0);
      }
    })().catch(() => {});
    await (async () => {
      if (await html.evaluate((e) => e.classList.contains("dark"))) {
        await uat.open("/");
        await page.getByRole("banner").getByRole("button", { name: "Settings" }).click();
        await page.getByRole("switch", { name: "Switch to light mode" }).click();
        await expect(html).not.toHaveClass(/(^|\s)dark(\s|$)/);
      }
    })().catch(() => {});
  }
});
