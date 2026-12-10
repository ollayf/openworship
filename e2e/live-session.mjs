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

check((await page.getByRole("button", { name: "Share set", exact: true }).count()) === 0, "Home has no Share set: a Set has no links until it is presented");

await page.locator("main section").first().getByRole("link", { name: "Present", exact: true }).click();
await page.waitForURL(/\/present\?gathering=/);
sets = await untilText(() => api("GET", `/workspaces/${ada.ws}/sets`, ada.token), (s) => !!s[0].live);
check(!!sets[0].live, "pressing Present started a live session");
await page.getByRole("button", { name: "Share", exact: true }).click();
const shareDialog = page.getByRole("dialog");
await shareDialog.getByRole("region", { name: "Sheet link", exact: true }).waitFor({ timeout: 15000 });
await page.screenshot({ path: out + "s3-live-share.png" });
const shownText = await shareDialog.innerText();
const { sheet_url: sheetUrlShown, projection_url: projectionUrlShown } = sets[0].live;
check(
  shownText.includes(sheetUrlShown) && shownText.includes(projectionUrlShown),
  "Share shows the session's Sheet link and Projection link, in their own case, so they work typed as shown",
);
check(
  (await shareDialog.getByRole("button", { name: "Copy Sheet link", exact: true }).count()) === 1 &&
    (await shareDialog.getByRole("button", { name: "Copy Projection link", exact: true }).count()) === 1,
  "each link has its own Copy",
);
check(!/turn on link|turn off link|screen link/i.test(shownText), "nothing to switch on or off, and no Screen link wording");
const screenUrl = base + new URL(projectionUrlShown).pathname;
await page.keyboard.press("Escape");
await shareDialog.waitFor({ state: "detached", timeout: 15000 });

const screenCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const screen = await screenCtx.newPage();
const screenErrors = [];
screen.on("pageerror", (e) => screenErrors.push(String(e)));
await screen.goto(screenUrl, { waitUntil: "networkidle" });
await screen.getByRole("button", { name: /close/i }).click().catch(() => {});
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
await untilBody(page, "Offline: phones and Screens aren't updating");
check((await page.locator("body").innerText()).toLowerCase().includes("offline: phones and screens aren't updating"), "offline: Present shows the offline icon and note");
await page.screenshot({ path: out + "s3-present-offline.png" });
await untilBody(output, "amazing grace how sweet");
check((await outputText()).toLowerCase().includes("amazing grace how sweet"), "offline: projector window still follows the operator");
check((await screenText()).toLowerCase().includes("my chains are gone"), "offline: remote screen holds the last slide");
await output.screenshot({ path: out + "s3-output-offline.png" });
await ctx.setOffline(false);
await untilBody(screen, "amazing grace how sweet");
check((await output.locator("body").innerText()).toLowerCase().indexOf("offline") === -1, "Output never shows the offline note");
check((await screenText()).toLowerCase().includes("amazing grace how sweet"), "back online: screen catches up");
await screen.screenshot({ path: out + "s3-screen-caught-up.png" });

const live = (await api("GET", `/workspaces/${ada.ws}/sets`, ada.token))[0].live;
await api("POST", `/live/${live.id}/end`, ada.token);
await untilBody(screen, "This Projection link has ended");
check((await screenText()).toLowerCase().includes("this projection link has ended"), "ending the session tells the Screen its Projection link has ended");

const { page: phone } = await signedInPage(browser, ada, { width: 390, height: 844 });
await phone.goto(base + "/", { waitUntil: "networkidle" });
await untilBody(phone, sets[0].title);
check((await phone.getByRole("button", { name: "Share set", exact: true }).count()) === 0, "the phone's Home has no Share set");

await page.goto(`${base}/present?gathering=${sets[0].id}&view=mobile`, { waitUntil: "networkidle" });
const again = await untilText(() => api("GET", `/workspaces/${ada.ws}/sets`, ada.token), (s) => !!s[0].live);
await page.getByRole("button", { name: "Share", exact: true }).click({ timeout: 15000 });
await page.getByRole("dialog").getByRole("region", { name: "Projection link", exact: true }).waitFor({ timeout: 15000 });
const againText = await page.getByRole("dialog").innerText();
check(
  againText.includes(again[0].live.sheet_url) &&
    againText.includes(again[0].live.projection_url) &&
    again[0].live.sheet_url !== sheetUrlShown &&
    again[0].live.projection_url !== projectionUrlShown,
  "presenting again after End session gives two new links",
);
await page.keyboard.press("Escape");
const presentLive = (await api("GET", `/workspaces/${ada.ws}/sets`, ada.token))[0].live;
if (presentLive) await api("POST", `/live/${presentLive.id}/end`, ada.token);
console.log("OPERATOR ERRORS", JSON.stringify(page.errors.filter((e) => !e.includes("ERR_INTERNET_DISCONNECTED") && !e.includes("Failed to fetch"))));
console.log("SCREEN ERRORS", JSON.stringify(screenErrors));
await browser.close();
