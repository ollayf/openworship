import { base, out, api, person, launch, signedInPage, check, untilBody } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";

const ada = await person(`ada-${Date.now()}@example.test`, "Ada");
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
  kind: "song",
  title: "Holy Forever",
  content: {
    slides: [
      { id: "v1", kind: "lyric", section: "Verse 1", lines: ["(G)A thousand generations"] },
      { id: "c1", kind: "lyric", section: "Chorus", lines: ["(C)Holy forever"] },
      { id: "c2", kind: "lyric", section: "Chorus", lines: ["(D)Your name is the highest"] },
      { id: "b1", kind: "lyric", section: "Bridge", lines: ["(Em)Hallelujah to the Lamb"] },
    ],
    chords: { key: "G", display: "letters" },
  },
});
const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, {
  title: "Sunday Links",
  entries: [{ item_id: song.id }],
});
const liveNow = async () => (await api("GET", `/sets/${set.id}`, ada.token)).live;
const text = async (p) => (await p.locator("body").innerText()).replace(/\s+/g, " ");
const path = (url) => new URL(url).pathname;

const browser = await launch();
const { page: laptop } = await signedInPage(browser, ada);

await laptop.goto(base + "/", { waitUntil: "networkidle" });
await untilBody(laptop, "Sunday Links");
check((await laptop.getByRole("button", { name: "Share set", exact: true }).count()) === 0, "Home has no Share set");

await laptop.goto(`${base}/present?gathering=${set.id}`, { waitUntil: "networkidle" });
const first = await untilText(liveNow, (l) => !!l);
check(!!first, "presenting starts the Live session");
await laptop.getByRole("button", { name: "Share", exact: true }).click({ timeout: 15000 });
const dialog = laptop.getByRole("dialog");
const sheetPart = dialog.getByRole("region", { name: "Sheet link", exact: true });
const projectionPart = dialog.getByRole("region", { name: "Projection link", exact: true });
await sheetPart.waitFor({ timeout: 15000 });
const dialogText = await dialog.innerText();
check(
  (await sheetPart.innerText()).includes(first.sheet_url) &&
    (await projectionPart.innerText()).includes(first.projection_url) &&
    path(first.sheet_url).startsWith("/sheet/") &&
    path(first.projection_url).startsWith("/projection/"),
  "Share shows the Sheet link and the Projection link with their addresses",
);
check(
  (await sheetPart.getByRole("button", { name: "Copy Sheet link", exact: true }).count()) === 1 &&
    (await projectionPart.getByRole("button", { name: "Copy Projection link", exact: true }).count()) === 1 &&
    (await sheetPart.getByRole("img", { name: "Sheet link QR code", exact: true }).count()) === 1 &&
    (await projectionPart.getByRole("img", { name: "Projection link QR code", exact: true }).count()) === 1,
  "each link has Copy and a QR code",
);
check(
  !/turn on link|turn off link|new link\b|is off|switched off/i.test(dialogText),
  "Share has nothing to switch on or off",
);
await laptop.screenshot({ path: out + "l1-share.png" });
await laptop.keyboard.press("Escape");
await dialog.waitFor({ state: "detached", timeout: 15000 });

const readerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const reader = await readerCtx.newPage();
const readerErrors = [];
reader.on("pageerror", (e) => readerErrors.push(String(e)));
await reader.goto(base + path(first.sheet_url), { waitUntil: "networkidle" });
await untilBody(reader, "A thousand generations", "Hallelujah to the Lamb");
check(
  (await text(reader)).includes("A thousand generations") && (await text(reader)).includes("Hallelujah to the Lamb"),
  "a signed-out reader opens the Sheet link and sees the whole Set",
);
await reader.waitForFunction(() => /\bEm\b/.test(document.body.innerText), null, { timeout: 10000 }).catch(() => {});
check(/\bEm\b/.test(await reader.locator("body").innerText()), "the Sheet page shows chords without being asked");

const pinned = async () =>
  reader.locator("section[aria-label^='Pinned ']").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
await reader.getByRole("button", { name: "Pin Chorus", exact: true }).click();
await reader.getByRole("button", { name: "Pin Bridge", exact: true }).click();
check(JSON.stringify(await pinned()) === JSON.stringify(["Pinned Chorus", "Pinned Bridge"]), "pins Chorus then Bridge");
const chorusPanel = (await reader.getByRole("region", { name: "Pinned Chorus", exact: true }).innerText()).replace(/\s+/g, " ");
check(
  chorusPanel.includes("Holy forever") && chorusPanel.includes("Your name is the highest"),
  "a pinned panel shows the whole section",
);
await reader.screenshot({ path: out + "l2-sheet-two-pins.png" });
await reader.getByRole("button", { name: "Pin Verse 1", exact: true }).click();
check(
  JSON.stringify(await pinned()) === JSON.stringify(["Pinned Bridge", "Pinned Verse 1"]),
  "a third pin replaces the one pinned first",
);
await reader
  .getByRole("region", { name: "Pinned Bridge", exact: true })
  .getByRole("button", { name: "Unpin Bridge", exact: true })
  .click();
check(JSON.stringify(await pinned()) === JSON.stringify(["Pinned Verse 1"]), "unpins from the panel");
await reader.reload({ waitUntil: "networkidle" });
await untilBody(reader, "A thousand generations");
await reader.locator("section[aria-label='Pinned Verse 1']").waitFor({ timeout: 10000 }).catch(() => {});
check(JSON.stringify(await pinned()) === JSON.stringify(["Pinned Verse 1"]), "the pins are kept after a reload");

const screenCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const screen = await screenCtx.newPage();
const screenErrors = [];
screen.on("pageerror", (e) => screenErrors.push(String(e)));
await screen.goto(base + path(first.projection_url), { waitUntil: "networkidle" });
await screen.getByRole("button", { name: /close/i }).click().catch(() => {});
await laptop.getByText("Hallelujah to the Lamb").first().click();
await untilBody(screen, "Hallelujah to the Lamb");
check((await text(screen)).includes("Hallelujah to the Lamb"), "the Projection link follows a slide change");
check(!/\bEm\b/.test(await screen.locator("body").innerText()), "the Projection page shows no chords");
await screen.screenshot({ path: out + "l3-projection.png" });

const oldScreen = await screenCtx.newPage();
await oldScreen.goto(`${base}/screen/${path(first.projection_url).split("/").pop()}`, { waitUntil: "networkidle" });
check(path(oldScreen.url()) === path(first.projection_url), "an old /screen/ address leads to the Projection page");
await oldScreen.close();

await laptop.getByRole("button", { name: "End session", exact: true }).click();
await laptop.getByRole("alertdialog").getByRole("button", { name: "End session", exact: true }).click();
await untilText(liveNow, (l) => !l);
check(!(await liveNow()), "End session ends the Live session");
await untilBody(reader, "This link has ended.");
check((await text(reader)).includes("This link has ended."), "the open Sheet page says the link has ended");
await untilBody(screen, "This Projection link has ended");
check((await text(screen)).toLowerCase().includes("this projection link has ended"), "the open Projection page says its link has ended");
const lateCtx = await browser.newContext();
const late = await lateCtx.newPage();
await late.goto(base + path(first.sheet_url), { waitUntil: "networkidle" });
await untilBody(late, "This link has ended.");
check((await text(late)).includes("This link has ended."), "the Sheet link opened after the end says it has ended");
for (const old of ["/follow/abc123", "/g/abc123"]) {
  await late.goto(base + old, { waitUntil: "networkidle" });
  await untilBody(late, "This link has ended.");
  check((await text(late)).trim() === "This link has ended.", `an old ${old.split("/")[1]} address says the link has ended`);
}

await laptop.reload({ waitUntil: "networkidle" });
const second = await untilText(liveNow, (l) => !!l);
await laptop.getByRole("button", { name: "Share", exact: true }).click({ timeout: 15000 });
await dialog.getByRole("region", { name: "Sheet link", exact: true }).waitFor({ timeout: 15000 });
const secondText = await dialog.innerText();
check(
  !!second &&
    second.sheet_url !== first.sheet_url &&
    second.projection_url !== first.projection_url &&
    secondText.includes(second.sheet_url) &&
    secondText.includes(second.projection_url),
  "presenting again gives two new addresses",
);
await laptop.keyboard.press("Escape");
const ending = await liveNow();
if (ending) await api("POST", `/live/${ending.id}/end`, ada.token);

console.log("ERRORS", JSON.stringify([...laptop.errors, ...readerErrors, ...screenErrors]));
await browser.close();
