import { base, out, api, person, launch, signedInPage, btns, check } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";
const ada = await person(`ada-${Date.now()}@example.test`, "Ada E2E");
const browser = await launch();
const { page } = await signedInPage(browser, ada);
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.getByRole("button", { name: /new item/i }).first().click();

await page.locator("[role=menuitem]", { hasText: /song/i }).first().click();
const ta = page.locator("textarea:visible").first();
await ta.waitFor({ timeout: 15000 }).catch(() => {});
console.log("URL", page.url());

await ta.click();
await ta.fill("Verse 1\nAmazing grace how sweet the sound\nThat saved a wretch like me\n\nChorus\nMy chains are gone\nI've been set free");
await page.keyboard.type(" ");
await page.locator("header").getByText("New Song").first().click();
await page.waitForTimeout(300);
const focused = page.locator(":focus");
console.log("focused tag", await focused.evaluate((e) => e.tagName + " " + (e.getAttribute("contenteditable")||"")).catch(()=>"none"));
await page.keyboard.press("Meta+A");
await page.keyboard.type("Amazing Grace E2E");
await page.keyboard.press("Enter");
const items = await untilText(
  () => api("GET", `/workspaces/${ada.ws}/items`, ada.token),
  (list) => list.length === 1 && list[0].title === "Amazing Grace E2E" && JSON.stringify(list[0].content).includes("Amazing grace how sweet the sound"),
);
await page.screenshot({ path: out + "s1-editor.png" });
console.log(JSON.stringify(items.map((i) => ({ t: i.title, v: i.version, n: i.content.slides.length, l: i.content.slides.map(s=>s.lines) }))));
check(items.length === 1 && items[0].title === "Amazing Grace E2E", "song saved to backend with its title");
check(JSON.stringify(items[0]?.content).includes("Amazing grace how sweet the sound"), "lyrics saved to backend");
const header = page.locator("header");
await header.getByText("Amazing Grace E2E").first().click();
await page.keyboard.press("Meta+A");
await page.keyboard.type("Amazing Grace Renamed");
await page.keyboard.press("Enter");
await page.reload({ waitUntil: "networkidle" });
await header.getByText("Amazing Grace Renamed").first().waitFor({ timeout: 15000 }).catch(() => {});
await page.screenshot({ path: out + "s1-renamed-after-reload.png" });
check((await header.getByText("Amazing Grace Renamed").count()) > 0, "a rename survives a reload straight after Enter");
const renamed = await untilText(
  () => api("GET", `/workspaces/${ada.ws}/items`, ada.token),
  (list) => list[0]?.title === "Amazing Grace Renamed",
);
check(renamed[0]?.title === "Amazing Grace Renamed", "the rename reached the backend");
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.getByText("Amazing Grace Renamed").first().waitFor({ timeout: 15000 }).catch(() => {});
await page.screenshot({ path: out + "s1-home.png" });
check((await page.getByText("Amazing Grace Renamed").count()) > 0, "song shows in catalogue after reload");
console.log("ERRORS", JSON.stringify(page.errors));
await browser.close();
