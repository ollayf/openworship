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

const shareSet = page.getByRole("button", { name: "Share set" });
const turnOn = page.getByRole("dialog").getByRole("button", { name: /^turn on link$/i });
await shareSet.click();
await turnOn.waitFor({ timeout: 15000 });
await page.keyboard.press("Escape");
await page.getByRole("dialog").waitFor({ state: "detached", timeout: 15000 });
await page.waitForTimeout(1000);
sets = await api("GET", `/workspaces/${ada.ws}/sets`, ada.token);
check(!sets[0].link, "opening and closing the Share dialog of a Set whose link is off leaves it off");
await shareSet.click();
await turnOn.click();
sets = await untilText(() => api("GET", `/workspaces/${ada.ws}/sets`, ada.token), (s) => !!s[0].link);
await untilBody(page, "/follow/");
check(!!sets[0].link && (await page.getByRole("dialog").innerText()).toLowerCase().includes(`/follow/${sets[0].link.code}`.toLowerCase()), "Turn on link switches the Set link on and the dialog shows its address");
await page.getByRole("dialog").getByRole("button", { name: /^turn off link$/i }).click();
await turnOn.waitFor({ timeout: 15000 });
sets = await untilText(() => api("GET", `/workspaces/${ada.ws}/sets`, ada.token), (s) => !s[0].link);
check(!sets[0].link && (await page.getByRole("dialog").count()) === 1, "Turn off link switches it off and the dialog stays open showing it off");
await page.keyboard.press("Escape");
await page.getByRole("dialog").waitFor({ state: "detached", timeout: 15000 });

await page.locator('[title="Go live"], [aria-label="Go live"]').first().click().catch(async () => {
});
await page.waitForTimeout(800);
await page.screenshot({ path: out + "s3-golive-dialog.png" });

const goBtn = page.getByRole("button", { name: /go live/i }).last();
await goBtn.click();
sets = await untilText(() => api("GET", `/workspaces/${ada.ws}/sets`, ada.token), (s) => !!s[0].live);
await untilBody(page, "/screen/", "screen link");
await turnOn.waitFor({ timeout: 15000 });
await page.screenshot({ path: out + "s3-live-share-off.png" });
check(!!sets[0].live, "going live started a live session");
sets = await api("GET", `/workspaces/${ada.ws}/sets`, ada.token);
check(!sets[0].link, "going live leaves the Set link off");
await turnOn.click();
sets = await untilText(() => api("GET", `/workspaces/${ada.ws}/sets`, ada.token), (s) => !!s[0].link);
await untilBody(page, "/screen/", "screen link", "/follow/");
await page.screenshot({ path: out + "s3-live-share.png" });
check(!!sets[0].link, "Turn on link in the live dialog switches the Set link on");
const screenUrl = base + new URL(sets[0].live.screen_url).pathname;
const pageText = (await page.locator("body").innerText()).toLowerCase();
check(pageText.includes("/screen/") && pageText.toLowerCase().includes("screen link"), "share dialog shows the screen link");
check(pageText.includes("/follow/"), "share dialog shows the follower link");
const shownText = await page.getByRole("dialog").innerText();
check(shownText.includes(`/follow/${sets[0].link.code}`) && shownText.includes(`/screen/${sets[0].live.screen_url.split("/screen/")[1]}`), "share dialog prints both links in their own case, so they work typed as shown");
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

await api("DELETE", `/sets/${sets[0].id}/link`, ada.token);
const { page: phone } = await signedInPage(browser, ada, { width: 390, height: 844 });
await phone.goto(base + "/", { waitUntil: "networkidle" });
await phone.getByRole("button", { name: "Share set" }).first().click({ timeout: 15000 });
const phoneOn = phone.getByRole("dialog").getByRole("button", { name: /^turn on link$/i });
await phoneOn.waitFor({ timeout: 15000 });
const phoneOff = (await api("GET", `/workspaces/${ada.ws}/sets`, ada.token))[0].link;
await phoneOn.click();
const phoneLinked = await untilText(() => api("GET", `/workspaces/${ada.ws}/sets`, ada.token), (s) => !!s[0].link);
check(!phoneOff && !!phoneLinked[0].link, "on the phone, Share set opens with the Set link off, and Turn on link switches it on");

await api("DELETE", `/sets/${sets[0].id}/link`, ada.token);
await page.goto(`${base}/present?gathering=${sets[0].id}&view=mobile`, { waitUntil: "networkidle" });
await page.locator('[aria-label="Go live"]').first().click({ timeout: 15000 });
await page.getByRole("dialog").getByRole("button", { name: /^go live$/i }).click();
await turnOn.waitFor({ timeout: 15000 });
await page.getByRole("dialog").getByRole("button", { name: "Copy screen URL" }).waitFor({ timeout: 15000 });
const onBox = await turnOn.boundingBox();
const barBox = await page.getByRole("dialog").getByRole("button", { name: "Copy screen URL" }).locator("xpath=..").boundingBox();
const presentTitle = await page.getByRole("dialog").getByRole("heading").innerText();
check(Math.abs(onBox.width - barBox.width) <= 2 && Math.abs(onBox.x - barBox.x) <= 2 && presentTitle === `${sets[0].title} is live!`, "Present's live dialog with the link off: Turn on link lines up with the Screen link bar, under the title \"<set> is live!\"");
await page.keyboard.press("Escape");
const presentLive = (await api("GET", `/workspaces/${ada.ws}/sets`, ada.token))[0].live;
if (presentLive) await api("POST", `/live/${presentLive.id}/end`, ada.token);
console.log("OPERATOR ERRORS", JSON.stringify(page.errors.filter((e) => !e.includes("ERR_INTERNET_DISCONNECTED") && !e.includes("Failed to fetch"))));
console.log("SCREEN ERRORS", JSON.stringify(screenErrors));
await browser.close();
