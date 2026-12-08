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
await page.getByRole("button", { name: "Output", exact: true }).click({ force: true });
await page.waitForTimeout(1000);
check(popups.length === 0, "offline, the Output button does not open a window that cannot load");
check(
  (await page.locator("body").innerText()).includes("Output can't open while offline"),
  "offline, the Output button says why no window opened",
);
await ctx.setOffline(false);

const set2 = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, { title: "Running Sunday", entries: [{ item_id: song.id }] });
const running = async () => (await api("GET", `/sets/${set2.id}`, ada.token)).live;
const desk = await signedInPage(browser, ada);
await desk.page.goto(`${base}/present?gathering=${set2.id}`, { waitUntil: "networkidle" });
const end = desk.page.getByRole("button", { name: "End session", exact: true });
await end.waitFor({ timeout: 15000 });
await desk.ctx.setOffline(true);
await desk.page.getByRole("status", { name: "Offline: phones and Screens aren't updating" }).waitFor({ timeout: 15000 });
check(
  (await end.getAttribute("aria-disabled")) === "true" &&
    (await desk.page.getByRole("button", { name: "Output", exact: true }).getAttribute("aria-disabled")) === "true",
  "offline, End session and Output are dimmed",
);
await end.click({ force: true });
await desk.page.waitForTimeout(800);
check((await desk.page.getByRole("alertdialog").count()) === 0, "offline, End session opens no question it cannot carry out");
check(
  (await desk.page.locator("body").innerText()).includes("The session can't end while offline. End it once the connection is back."),
  "offline, End session says why it can't work until the connection is back",
);
await desk.page.screenshot({ path: `${out}end-session-offline.png` });
await desk.ctx.setOffline(false);
await desk.page.waitForFunction(() => !document.querySelector('[aria-label="End session"][aria-disabled="true"]'), null, { timeout: 15000 }).catch(() => {});
await desk.page.waitForTimeout(2000);
check(!!(await running()), "the end was not kept for later: back online, the session is still running");
await end.click();
await desk.page.getByRole("alertdialog").getByRole("button", { name: "End session", exact: true }).click();
await desk.page.waitForTimeout(1500);
check(!(await running()), "back online, End session ends the session");
await browser.close();
