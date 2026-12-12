import { base, out, api, person, launch, signedInPage, check, untilBody } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";

const ada = await person(`ada-${Date.now()}@example.test`, "Ada");
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
  kind: "song",
  title: "Amazing Grace",
  content: {
    slides: [
      { id: "s1", kind: "lyric", section: "Verse 1", lines: ["First slide words"] },
      { id: "s2", kind: "lyric", section: "Verse 2", lines: ["Second slide words"] },
      { id: "s3", kind: "lyric", section: "Chorus", lines: ["Third slide words"] },
    ],
  },
});
const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, {
  title: "Sunday",
  entries: [{ item_id: song.id }],
});
const liveNow = async () => {
  const summary = (await api("GET", `/sets/${set.id}`, ada.token)).live;
  return summary ? api("GET", `/live/${summary.id}`, ada.token) : null;
};
const text = async (p) => (await p.locator("body").innerText()).replace(/\s+/g, " ");

const browser = await launch();
const { page: laptop, ctx: laptopCtx } = await signedInPage(browser, ada);
await laptop.goto(base + "/", { waitUntil: "networkidle" });
const card = laptop.locator("main section").first();
check(
  (await card.getByRole("link", { name: "Present", exact: true }).count()) === 1 &&
    (await card.getByRole("button", { name: "Edit", exact: true }).count()) === 1 &&
    (await card.getByRole("button", { name: "Export", exact: true }).count()) === 1 &&
    (await laptop.getByRole("button", { name: "Go live", exact: true }).count()) === 0 &&
    (await laptop.getByRole("button", { name: "End session", exact: true }).count()) === 0,
  "the Set card has Edit, Present and Export with words, and no Go live or End session",
);
await card.getByRole("link", { name: "Present", exact: true }).click();
await laptop.waitForURL(/\/present\?gathering=/);
const live = await untilText(liveNow, (l) => !!l);
check(!!live, "pressing Present starts the Live session in the background");
const qr = laptop.getByRole("img", { name: "QR code to control from your phone", exact: true });
await qr.waitFor({ timeout: 15000 });
const joinUrl = await qr.getAttribute("data-join-url");
check(joinUrl === live.join_url, "Present shows a QR code for this session's address");
check(
  (await laptop.getByRole("button", { name: "End session", exact: true }).count()) === 1 &&
    (await laptop.getByRole("button", { name: "Share", exact: true }).count()) === 1,
  "Present's top bar has Share and End session",
);
await laptop.getByText("First slide words").first().click();
await untilText(liveNow, (l) => l?.state?.slideId === "s1");
await laptop.screenshot({ path: out + "p1-present-live.png" });

const output = await laptopCtx.newPage();
await output.goto(base + "/output", { waitUntil: "networkidle" });
await untilBody(output, "First slide words");
check((await text(output)).includes("First slide words"), "Output shows the computer's slide");

const { page: phone } = await signedInPage(browser, ada, { width: 390, height: 844 });
await phone.goto(base + new URL(joinUrl).pathname, { waitUntil: "networkidle" });
const slide3 = phone.getByRole("button", { name: "Amazing Grace, slide 3", exact: true });
await slide3.waitFor({ timeout: 15000 });
check(
  (await phone.getByRole("button", { name: "Take control", exact: true }).count()) === 0,
  "a signed-in person who may present goes straight to the phone remote, no question",
);
await phone.screenshot({ path: out + "p2-phone-remote.png" });
const tappedAt = Date.now();
await slide3.click();
await untilBody(output, "Third slide words");
const tapTook = Date.now() - tappedAt;
check(tapTook < 2500, `the phone's first tap reaches the computer's Output within about 2 s (${tapTook} ms)`);
await untilBody(laptop, "Amazing Grace · 3");
check((await text(output)).includes("Third slide words"), "the computer's Output follows the phone's slide");
check((await text(laptop)).toLowerCase().includes("amazing grace · 3"), "the computer's Present follows the phone's slide");
await laptop.waitForTimeout(3500);
const afterPhone = await liveNow();
check(afterPhone.state.slideId === "s3", "the computer does not send the phone's change back over it");

const item = await api("GET", `/items/${song.id}`, ada.token);
const changedSlides = item.content.slides.map((sl) =>
  sl.id === "s3" ? { ...sl, lines: ["Third slide words, changed"] } : sl,
);
const changedAt = Date.now();
await api("PUT", `/items/${song.id}`, ada.token, {
  title: item.title,
  content: { ...item.content, slides: changedSlides },
  version: item.version,
});
await untilBody(output, "Third slide words, changed");
const outputTook = Date.now() - changedAt;
await untilBody(phone, "Third slide words, changed");
const phoneTook = Date.now() - changedAt;
check(
  (await text(output)).includes("Third slide words, changed") && outputTook < 3000,
  `a change to an Item reaches the computer's Output without moving the slide (${outputTook} ms)`,
);
check(phoneTook < 3000, `a change to an Item reaches the phone remote within about 2 s (${phoneTook} ms)`);
check((await liveNow()).state.slideId === "s3", "the Set change does not move the current slide");
check((await text(phone)).includes("Third slide words, changed"), "the change reaches the phone remote");

await laptop.bringToFront();
await laptop.getByText("Second slide words").first().click();
await untilText(liveNow, (l) => l?.state?.slideId === "s2");
await phone.waitForFunction(
  () => !!document.querySelector('[aria-label="Amazing Grace, slide 2"].border-\\[var\\(--live-color\\)\\]'),
  null,
  { timeout: 15000 },
).catch(() => {});
check((await liveNow()).state.slideId === "s2", "a change on the computer becomes the session's slide");
check(
  (await phone.locator('[aria-label="Amazing Grace, slide 2"]').getAttribute("class")).includes("--live-color"),
  "the phone remote follows the computer's slide",
);

const visitorCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const visitor = await visitorCtx.newPage();
await visitor.goto(base + new URL(joinUrl).pathname, { waitUntil: "networkidle" });
await untilBody(visitor, "First slide words", "Third slide words");
const visitorText = await text(visitor);
check(
  visitorText.includes("First slide words") && visitorText.includes("Third slide words"),
  "a signed-out visitor who scans gets the whole Set in the Follower view",
);
check(
  (await visitor.getByRole("link", { name: "Sign in to control", exact: true }).count()) === 1,
  "the Follower view has a small Sign in to control",
);
check(
  (await visitor.getByRole("button", { name: "Pin Chorus", exact: true }).count()) === 1,
  "the QR's Follower view is the Sheet page, with a pin on each section",
);
await visitor.screenshot({ path: out + "p3-follower.png" });

const { page: desk } = await signedInPage(browser, ada);
await desk.goto(`${base}/present?gathering=${set.id}`, { waitUntil: "networkidle" });
const takeControl = desk.getByRole("button", { name: "Take control", exact: true });
await takeControl.waitFor({ timeout: 15000 });
check(
  (await desk.getByRole("alertdialog").innerText()).includes("This Set is being presented from another computer."),
  "a second computer is asked before it takes control",
);
check(
  (await desk.getByRole("button", { name: "Just watch", exact: true }).count()) === 1,
  "the second computer may just watch",
);
await desk.screenshot({ path: out + "p4-second-computer-asked.png" });
await takeControl.click();
const takeBack = laptop.getByRole("button", { name: "Take control back", exact: true });
await takeBack.waitFor({ timeout: 15000 });
check((await text(laptop)).includes("Another computer took control"), "the first computer is told another computer took control");
check(
  (await laptop.getByRole("button", { name: "End session", exact: true }).count()) === 0,
  "a computer that lost control does not show End session",
);
await laptop.screenshot({ path: out + "p5-first-computer-lost.png" });
await desk.getByText("Third slide words").first().click();
await untilBody(output, "Third slide words");
check((await text(output)).includes("Third slide words"), "the first computer keeps its Output, following the slides");

await desk.getByRole("button", { name: "End session", exact: true }).click();
check(
  (await desk.getByRole("alertdialog").innerText()).includes(
    "Screens go dark, phones stop controlling, and the Sheet link and the Projection link stop working.",
  ),
  "End session asks first",
);
await desk.getByRole("alertdialog").getByRole("button", { name: "End session", exact: true }).click();
await untilText(liveNow, (l) => !l);
check(!(await liveNow()), "End session ends the Live session");
await untilBody(visitor, "This session has ended.");
check((await text(visitor)).includes("This session has ended."), "the Follower view says the session has ended");

console.log("ERRORS", JSON.stringify([...laptop.errors, ...phone.errors, ...desk.errors]));
await browser.close();
