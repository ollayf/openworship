import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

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

async function presentSet(page, uat, songs) {
  const main = page.getByRole("main");
  await uat.open("/");
  await expect(main.getByText(songs[0]).first()).toBeVisible();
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
  for (const title of songs) {
    await search.fill(title);
    await card.getByRole("button", { name: `${title} song` }).click();
  }
  await expect(card.getByRole("listitem")).toHaveCount(songs.length);
  await card.getByRole("button", { name: "Done", exact: true }).click();
  await main.locator(`a[href="${present}"]`).click();
  await page.waitForURL(/\/present/);
}

const slide = (page, text) =>
  page.getByRole("main").getByRole("button", { name: new RegExp(`^${text} \\d+$`) });

async function endSession(page) {
  await page.getByRole("banner").getByRole("button", { name: "End session" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "End session" }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: "End session" })).toHaveCount(
    0,
  );
}

test("output-follows", async ({ page, uat }) => {
  const id = Date.now().toString(36);
  const first = `Follow A ${id}`;
  const second = `Follow B ${id}`;
  let output;
  let firstPresent = "";
  await signIn(uat);
  await uat.act(
    "On Home, click Present on a set with a song of at least two slides (made first when there is none), click Output in the top bar, then go back to the Present tab and click the first slide",
    page.locator("body"),
    async () => {
      await makeSong(page, uat, first, "Echo one\n---\nEcho two\n---\nEcho three");
      await makeSong(page, uat, second, "Golf one\n---\nGolf two");
      await presentSet(page, uat, [first]);
      firstPresent = page.url();
      const opened = page.context().waitForEvent("page");
      await page.getByRole("banner").getByRole("button", { name: "Output" }).click();
      output = await opened;
      await output.waitForLoadState();
      await page.bringToFront();
      await slide(page, "Echo one").click();
    },
  );
  await uat.check(
    "→ The Output window shows that slide without being clicked",
    output.locator("body"),
    async (el) => {
      await expect(output).toHaveURL(/\/output$/);
      await expect(el).toContainText("Echo one");
    },
  );
  await uat.act(
    "Without touching the Output window, press → twice in Present",
    page.locator("body"),
    async () => {
      await page.keyboard.press("ArrowRight");
      await expect(output.locator("body")).toContainText("Echo two");
      await page.keyboard.press("ArrowRight");
    },
  );
  await uat.check(
    "→ The Output window follows each change straight away",
    output.locator("body"),
    async (el) => {
      await expect(el).toContainText("Echo three");
    },
  );
  await uat.act(
    "Click Home in Present, then click Present on a second, different set whose first song has at least two slides (made first when there is none), and click its first slide",
    page.getByRole("link", { name: "Home" }),
    async () => {
      await presentSet(page, uat, [second]);
      await slide(page, "Golf one").click();
    },
  );
  await uat.check(
    "→ The Output window shows the second set's slide, not the first set's",
    output.locator("body"),
    async (el) => {
      await expect(el).toContainText("Golf one");
      const shown = (text) =>
        output.evaluate((t) => {
          const hit = [...document.querySelectorAll("body *")].find(
            (n) => n.childElementCount === 0 && n.textContent?.includes(t),
          );
          for (let n = hit; n; n = n.parentElement)
            if (getComputedStyle(n).opacity === "0" || getComputedStyle(n).visibility === "hidden")
              return false;
          return !!hit;
        }, text);
      await expect.poll(() => shown("Golf one")).toBe(true);
      await expect.poll(() => shown("Echo three")).toBe(false);
    },
  );
  await uat.act("Press → in Present", page.locator("body"), () =>
    page.keyboard.press("ArrowRight"),
  );
  await uat.check(
    "→ The Output window follows, still without a click",
    output.locator("body"),
    async (el) => {
      await expect(el).toContainText("Golf two");
    },
  );
  await endSession(page);
  await page.goto(firstPresent);
  await endSession(page);
});
