import { api, base, check, launch, out, person, signedInPage } from "./lib.mjs";

const ada = await person(`ada-offline-${Date.now()}@example.test`, "Ada");
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
  kind: "song",
  title: "Amazing Grace",
  content: { slides: [{ id: "s1", kind: "lyric", section: "Verse 1", lines: ["Offline slide words"] }] },
});
await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, { title: "Offline Sunday", entries: [{ item_id: song.id }] });

const browser = await launch();
const { page, ctx } = await signedInPage(browser, ada);
await page.goto(`${base}/`, { waitUntil: "networkidle" });
await page.getByText("Offline Sunday").first().waitFor({ timeout: 15000 });
await page.waitForTimeout(4000);
await ctx.setOffline(true);
await page.locator("main section").first().getByRole("link", { name: "Present", exact: true }).click();
await page.getByText("Offline slide words").first().waitFor({ timeout: 10000 }).catch(() => {});
check(
  page.url().includes("/present") && (await page.getByText("Offline slide words").count()) > 0,
  "after Home loaded online, pressing Present offline opens Present with the slides",
);
await page.getByRole("status").filter({ hasText: "Offline: phones and Screens aren't updating" }).waitFor({ timeout: 10000 }).catch(() => {});
check(
  (await page.getByRole("status").filter({ hasText: "Offline: phones and Screens aren't updating" }).count()) === 1,
  "Present opened offline says phones and Screens aren't updating",
);
await page.screenshot({ path: `${out}present-offline.png` });
const popups = [];
ctx.on("page", (p) => popups.push(p));
await page.getByRole("button", { name: "Output", exact: true }).click();
await page.waitForTimeout(1000);
check(popups.length === 0, "offline, the Output button does not open a window that cannot load");
check(
  (await page.locator("body").innerText()).includes("Output can't open while offline"),
  "offline, the Output button says why no window opened",
);
await ctx.setOffline(false);
await browser.close();
