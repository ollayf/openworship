import path from "node:path";
import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const photo = path.join(root, "e2e/photo.png");
const pdf = path.join(root, "uat/fixtures/two-pages.pdf");

const tiles = (page) => page.locator("[data-media-tile]");
const pictureOf = (tile) => tile.locator('div[style*="background-image"]').first();
const pictureUrl = async (tile) =>
  (await pictureOf(tile).getAttribute("style")).match(/url\("?([^")]+)"?\)/)[1];

async function newMedia(page, uat) {
  await uat.open("/");
  await page.getByRole("button", { name: "New", exact: true }).last().click();
  await page.getByRole("menuitem", { name: "New Media" }).click();
  await page.waitForURL(/\/set\//);
}

async function uploadPhoto(page) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByText(/Drop images, PDFs or videos here or click to browse/i).click();
  await (await chooser).setFiles(photo);
}

test("media", async ({ page, uat }) => {
  await signIn(uat);
  await uat.act(
    "Click New beside the Catalogue, then New Media, and upload e2e/photo.png",
    page.locator("body"),
    async () => {
      await newMedia(page, uat);
      await uploadPhoto(page);
    },
  );
  await uat.check("→ The picture shows as a slide", tiles(page).first(), async (el) => {
    await expect(tiles(page)).toHaveCount(1);
    await expect(pictureOf(el)).toHaveAttribute(
      "style",
      /background-image: url\("?\/api\/media\/files\/[^")]+"?\)/,
    );
    const file = (await pictureUrl(el)).split("?")[0];
    await expect(page.locator(`div[style*="${file}"]`)).toHaveCount(2);
  });

  let first = "";
  await uat.act(
    "Import uat/fixtures/two-pages.pdf",
    page.getByRole("button", { name: "Add image" }),
    async (el) => {
      first = await pictureUrl(tiles(page).first());
      const chooser = page.waitForEvent("filechooser");
      await el.click();
      await (await chooser).setFiles(pdf);
    },
  );
  await uat.check(
    "→ The PDF's two pages become two slides",
    tiles(page).first().locator("xpath=.."),
    async () => {
      await expect(tiles(page)).toHaveCount(3);
      for (const n of [1, 2]) {
        await expect(tiles(page).nth(n)).toContainText(String(n + 1));
        await expect(pictureOf(tiles(page).nth(n))).toHaveAttribute(
          "style",
          /background-image: url\("?\/api\/media\/files\/[^")]+"?\)/,
        );
      }
      const urls = [];
      for (const n of [0, 1, 2]) urls.push(await pictureUrl(tiles(page).nth(n)));
      expect(urls[0]).toBe(first);
      expect(new Set(urls).size).toBe(3);
    },
  );

  const stepper = page.getByRole("button", { name: "Longer auto advance" });
  await uat.act(
    "Turn on auto-advance",
    page.getByRole("button", { name: "Show the media functions" }),
    async (el) => {
      await el.click();
      await stepper.click();
    },
  );
  await uat.check(
    "→ Auto-advance shows as on with its timing",
    page.getByText("Auto advance", { exact: true }).locator("xpath=.."),
    async (el) => {
      await expect(el.getByRole("textbox")).toHaveValue("2");
      await expect(el).toContainText("s");
      await expect(page.getByRole("button", { name: "Shorter auto advance" })).toBeEnabled();
      await expect(page.getByRole("switch", { name: "Loop" })).toBeVisible();
    },
  );
});

test("media~picture-link", async ({ page, uat }) => {
  await signIn(uat);
  let address = "";
  await uat.act(
    "Open a media item with a picture (made first from e2e/photo.png when there is none) and read the picture's address",
    page.locator("body"),
    async () => {
      await newMedia(page, uat);
      await uploadPhoto(page);
      await expect(tiles(page)).toHaveCount(1);
      const item = page.url();
      await page.waitForLoadState("networkidle");
      await uat.open("/");
      await uat.open(item);
      await expect(tiles(page)).toHaveCount(1);
      address = await pictureUrl(tiles(page).first());
    },
  );
  await uat.check("→ The address carries ?e=… and &s=…", tiles(page).first(), async (el) => {
    await expect(pictureOf(el)).toHaveAttribute("style", /\?e=\d+&s=[\w-]+/);
    expect(address).toMatch(/\?e=\d+&s=[\w-]+$/);
  });
});

test("media~youtube", async ({ page, uat }) => {
  await signIn(uat);
  let poster;
  await uat.act(
    "Open a new media item and add a YouTube slide from a YouTube link",
    page.locator("body"),
    async () => {
      await newMedia(page, uat);
      poster = page.waitForResponse(/i\.ytimg\.com\/vi\/dQw4w9WgXcQ\//);
      await page
        .getByPlaceholder("PASTE A YOUTUBE OR VIDEO LINK")
        .fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
      await page.getByRole("button", { name: "Add video link" }).click();
    },
  );
  await uat.check("→ The video's slide shows its preview", tiles(page).first(), async (el) => {
    await expect(tiles(page)).toHaveCount(1);
    await expect(
      el.locator('div[style*="i.ytimg.com/vi/dQw4w9WgXcQ/"]').locator("svg"),
    ).toBeVisible();
    expect((await poster).status()).toBe(200);
    await expect(page.getByRole("switch", { name: "Autoplay when live" })).toBeVisible();
  });
});
