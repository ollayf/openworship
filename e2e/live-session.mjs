import { base, out, api, person, launch, signedInPage, btns, check, untilBody } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";
const ada = await person(`ada-${Date.now()}@example.test`, "Ada E2E");
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, { kind: "song", title: "Amazing Grace", content: { slides: [
  { id: "s1", kind: "lyric", section: "Verse 1", lines: ["Amazing grace how sweet the sound", "That saved a wretch like me"] },
  { id: "s2", kind: "lyric", section: "Chorus", lines: ["My chains are gone", "I've been set free"] } ] } });
const browser = await launch();
const { page, ctx } = await signedInPage(browser, ada);
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.getByRole("button", { name: /^new$/i }).first().click();
await page.getByText("Amazing Grace").first().dragTo(page.getByText(/drag an item in/i).first());
let sets = await untilText(() => api("GET", `/workspaces/${ada.ws}/sets`, ada.token), (s) => s[0]?.entries.length === 1 && s[0].entries[0].item_id === song.id);
check(sets[0]?.entries.length === 1 && sets[0].entries[0].item_id === song.id, "drag-adding the song saved the entry");
await page.screenshot({ path: out + "s3-gathering.png" });

await page.locator('[title="Go live"], [aria-label="Go live"]').first().click().catch(async () => {
});
await page.waitForTimeout(800);
await page.screenshot({ path: out + "s3-golive-dialog.png" });

const goBtn = page.getByRole("button", { name: /go live/i }).last();
await goBtn.click();
sets = await untilText(() => api("GET", `/workspaces/${ada.ws}/sets`, ada.token), (s) => !!s[0].live && !!s[0].link);
await untilBody(page, "/screen/", "screen link", "/follow/");
await page.screenshot({ path: out + "s3-live-share.png" });
check(!!sets[0].live, "going live started a live session");
check(!!sets[0].link, "share dialog switched the set link on");
const screenUrl = base + new URL(sets[0].live.screen_url).pathname;
const pageText = (await page.locator("body").innerText()).toLowerCase();
check(pageText.includes("/screen/") && pageText.toLowerCase().includes("screen link"), "share dialog shows the screen link");
check(pageText.includes("/follow/"), "share dialog shows the follower link");
await page.keyboard.press("Escape");

const screenCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const screen = await screenCtx.newPage();
const screenErrors = [];
screen.on("pageerror", (e) => screenErrors.push(String(e)));
await screen.goto(screenUrl, { waitUntil: "networkidle" });
await screen.getByRole("button", { name: /close/i }).click().catch(() => {});
await page.goto(`${base}/present?gathering=${sets[0].id}`, { waitUntil: "networkidle" });
await page.getByText("Amazing grace how sweet the sound").first().waitFor({ timeout: 15000 }).catch(() => {});
await page.screenshot({ path: out + "s3-present.png" });

const output = await ctx.newPage();
await output.goto(base + "/output", { waitUntil: "networkidle" });
await page.bringToFront();
await page.getByText("Amazing grace how sweet the sound").first().click();
await untilBody(screen, "amazing grace how sweet");
await untilBody(output, "amazing grace how sweet");
await screen.screenshot({ path: out + "s3-screen-1.png" });
const screenText = async () => (await screen.locator("body").innerText()).replace(/\s+/g, " ");
const outputText = async () => (await output.locator("body").innerText()).replace(/\s+/g, " ");
check((await screenText()).toLowerCase().includes("amazing grace how sweet"), "screen shows the slide the operator chose");
check((await outputText()).toLowerCase().includes("amazing grace how sweet"), "projector window shows it");

await page.keyboard.press("ArrowRight");
await untilBody(screen, "my chains are gone");
check((await screenText()).toLowerCase().includes("my chains are gone"), "next slide reaches the screen");

await ctx.setOffline(true);
await page.keyboard.press("ArrowLeft");
await page.waitForTimeout(1500);
await untilBody(output, "amazing grace how sweet");
check((await outputText()).toLowerCase().includes("amazing grace how sweet"), "offline: projector window still follows the operator");
check((await screenText()).toLowerCase().includes("my chains are gone"), "offline: remote screen holds the last slide");
await output.screenshot({ path: out + "s3-output-offline.png" });
await ctx.setOffline(false);
await untilBody(screen, "amazing grace how sweet");
check((await screenText()).toLowerCase().includes("amazing grace how sweet"), "back online: screen catches up");
await screen.screenshot({ path: out + "s3-screen-caught-up.png" });

const live = (await api("GET", `/workspaces/${ada.ws}/sets`, ada.token))[0].live;
await api("POST", `/live/${live.id}/end`, ada.token);
await untilBody(screen, "ended");
check((await screenText()).toLowerCase().includes("ended"), "ending the session tells the screen");
console.log("OPERATOR ERRORS", JSON.stringify(page.errors.filter((e) => !e.includes("ERR_INTERNET_DISCONNECTED") && !e.includes("Failed to fetch"))));
console.log("SCREEN ERRORS", JSON.stringify(screenErrors));
await browser.close();
