import { base, out, api, person, launch, signedInPage, check, untilBody } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";

const FOLLOW_MS = 5000 + 2000;
const CHANNEL = /\/api\/live-channel|\/realtime\/v1\//;
const path = (url) => new URL(url).pathname;
const text = async (p) => (await p.locator("body").innerText()).replace(/\s+/g, " ");

const ada = await person(`ada-${Date.now()}@example.test`, "Ada");
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
  kind: "song",
  title: "Cut Off",
  content: {
    slides: [
      { id: "v1", kind: "lyric", section: "Verse 1", lines: ["Morning has broken"] },
      { id: "c1", kind: "lyric", section: "Chorus", lines: ["Blackbird has spoken"] },
      { id: "b1", kind: "lyric", section: "Bridge", lines: ["Praise for the singing"] },
    ],
  },
});
const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, {
  title: "No Channel",
  entries: [{ item_id: song.id }],
});
const liveNow = async () => (await api("GET", `/sets/${set.id}`, ada.token)).live;

const browser = await launch();
const cutOff = async (viewport) => {
  const ctx = await browser.newContext({ viewport });
  const refused = [];
  await ctx.routeWebSocket(CHANNEL, (ws) => {
    refused.push(ws.url());
    ws.close();
  });
  const page = await ctx.newPage();
  page.refused = refused;
  return page;
};
const within = async (page, words, ms) => {
  const t = Date.now();
  await page
    .waitForFunction((w) => document.body.innerText.replace(/\s+/g, " ").toLowerCase().includes(w), words.toLowerCase(), {
      timeout: ms,
    })
    .catch(() => {});
  return { ok: (await text(page)).toLowerCase().includes(words.toLowerCase()), ms: Date.now() - t };
};
const current = (page) =>
  page.locator('[aria-current="true"]').evaluateAll((els) => els.map((e) => e.innerText).join(" "));

const { page: laptop } = await signedInPage(browser, ada);
await laptop.goto(`${base}/present?gathering=${set.id}`, { waitUntil: "networkidle" });
const live = await untilText(liveNow, (l) => !!l);
check(!!live, "presenting starts the Live session");
await laptop.getByText("Morning has broken").first().click();

const screen = await cutOff({ width: 1440, height: 900 });
await screen.goto(base + path(live.projection_url), { waitUntil: "networkidle" });
await screen.getByRole("button", { name: "Close", exact: true }).click({ timeout: 15000 });
const sheet = await cutOff({ width: 390, height: 844 });
await sheet.goto(base + path(live.sheet_url), { waitUntil: "networkidle" });
await untilBody(sheet, "Praise for the singing");
await untilBody(screen, "Morning has broken");
check(screen.refused.length > 0 && sheet.refused.length > 0, "the live channel is refused to the Projection page and the Sheet page");

await laptop.getByText("Praise for the singing").first().click();
const seen = await within(screen, "Praise for the singing", FOLLOW_MS);
check(seen.ok, `with no live channel, the Projection page follows a Slide change within ${FOLLOW_MS} ms (${seen.ms} ms)`);
const t = Date.now();
await sheet
  .waitForFunction(() => [...document.querySelectorAll('[aria-current="true"]')].some((e) => e.innerText.includes("Praise for the singing")), null, {
    timeout: FOLLOW_MS,
  })
  .catch(() => {});
check(
  (await current(sheet)).includes("Praise for the singing"),
  `with no live channel, the Sheet page marks the current section within ${FOLLOW_MS} ms (${Date.now() - t} ms)`,
);
await screen.screenshot({ path: out + "nc1-projection-following.png" });
await sheet.screenshot({ path: out + "nc2-sheet-following.png" });

await laptop.getByRole("button", { name: "End session", exact: true }).click();
await laptop.getByRole("alertdialog").getByRole("button", { name: "End session", exact: true }).click();
await untilText(liveNow, (l) => !l);
const [screenEnd, sheetEnd] = await Promise.all([
  within(screen, "This Projection link has ended", FOLLOW_MS),
  within(sheet, "This link has ended.", FOLLOW_MS),
]);
check(screenEnd.ok, `with no live channel, the Projection page says its link has ended (${screenEnd.ms} ms)`);
check(sheetEnd.ok, `with no live channel, the Sheet page says its link has ended (${sheetEnd.ms} ms)`);

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  const ctx = await browser.newContext({ viewport });
  const ended = await ctx.newPage();
  await ended.goto(base + path(live.projection_url), { waitUntil: "networkidle" });
  await untilBody(ended, "This Projection link has ended");
  check(
    (await text(ended)).toLowerCase().includes("this projection link has ended") &&
      (await ended.getByRole("alertdialog").count()) === 0 &&
      !(await text(ended)).includes("Connect a screen"),
    `an ended Projection link says so at once, with no Connect a screen box (${viewport.width}x${viewport.height})`,
  );
  await ended.screenshot({ path: out + `nc3-ended-projection-${viewport.width}x${viewport.height}.png` });
  await ctx.close();
}

const bea = await person(`bea-${Date.now()}@example.test`, "Bea");
const phoneSong = await api("POST", `/workspaces/${bea.ws}/items`, bea.token, {
  kind: "song",
  title: "Kitchen Table",
  content: { slides: [{ id: "k1", kind: "lyric", section: "Verse 1", lines: ["Gathered round the table"] }] },
});
const phoneSet = await api("POST", `/workspaces/${bea.ws}/sets`, bea.token, {
  title: "Home Gathering",
  entries: [{ item_id: phoneSong.id }],
});
const { page: phone } = await signedInPage(browser, bea, { width: 390, height: 844 });
await phone.goto(base + "/", { waitUntil: "networkidle" });
await phone.getByRole("button", { name: "Present", exact: true }).click();
const phoneLive = await untilText(async () => (await api("GET", `/sets/${phoneSet.id}`, bea.token)).live, (l) => !!l);
await untilBody(phone, phoneLive.projection_code);
check(
  (await text(phone)).includes(phoneLive.projection_code) && (await phone.getByText("Gathered round the table").count()) === 0,
  "on an upright phone, Present shows the Projection link page while no Screen has joined",
);
await phone.getByRole("button", { name: "Share", exact: true }).click({ timeout: 15000 }).catch(() => {});
const dialog = phone.getByRole("dialog");
const sheetPart = dialog.getByRole("region", { name: "Sheet link", exact: true });
const projectionPart = dialog.getByRole("region", { name: "Projection link", exact: true });
await sheetPart.waitFor({ timeout: 15000 }).catch(() => {});
check(
  (await sheetPart.count()) === 1 &&
    (await projectionPart.count()) === 1 &&
    (await sheetPart.innerText()).includes(phoneLive.sheet_url) &&
    (await projectionPart.innerText()).includes(phoneLive.projection_url),
  "before any Screen joins, Share on the phone shows the Sheet link and the Projection link",
);
await phone.waitForTimeout(400);
await phone.screenshot({ path: out + "nc4-phone-share-before-screen.png" });
const follower = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
await follower.goto(base + path(phoneLive.sheet_url), { waitUntil: "networkidle" });
await untilBody(follower, "Gathered round the table");
check((await text(follower)).includes("Gathered round the table"), "the Sheet link from the phone's Share opens the Sheet page");
await api("POST", `/live/${phoneLive.id}/end`, bea.token);

console.log("ERRORS", JSON.stringify([...laptop.errors, ...phone.errors]));
await browser.close();
