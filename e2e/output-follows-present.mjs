import { api, base, check, launch, out, person, signedInPage, untilBody } from "./lib.mjs";

const ada = await person(`ada-output-${Date.now()}@example.test`, "Ada");
const item = (title, words) =>
  api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
    kind: "song",
    title,
    content: {
      slides: words.map((w, i) => ({ id: `${title[0].toLowerCase()}${i + 1}`, kind: "lyric", section: `Verse ${i + 1}`, lines: [w] })),
    },
  });
const first = await item("Morning Song", ["Morning first words", "Morning last words"]);
const second = await item("Evening Song", ["Evening first words", "Evening middle words", "Evening last words"]);
const setA = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, {
  title: "First Set",
  entries: [{ item_id: first.id }, { item_id: second.id }],
});

const browser = await launch();
const { ctx, page: present } = await signedInPage(browser, ada);
await present.goto(`${base}/present?gathering=${setA.id}`, { waitUntil: "networkidle" });
await present.getByText("Morning first words").first().click();

const [output] = await Promise.all([
  ctx.waitForEvent("page"),
  present.getByRole("button", { name: "Output", exact: true }).click(),
]);
await output.waitForLoadState("domcontentloaded");
await present.bringToFront();
const shows = async (words) => {
  await untilBody(output, words);
  return (await output.locator("body").innerText()).includes(words);
};
check(await shows("Morning first words"), "the Output button opens an Output window that shows the live slide");
check(await output.evaluate(() => window.opener === null), "the Output window cannot reach back into Present");
await output.evaluate(() => {
  window.__pause = 0;
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    window.__pause = Math.max(window.__pause, now - last);
    last = now;
  }, 20);
});
await present.waitForTimeout(200);
await present.evaluate(() => {
  const end = performance.now() + 1000;
  while (performance.now() < end) {}
});
await present.waitForTimeout(200);
const pause = await output.evaluate(() => Math.round(window.__pause));
check(pause < 500, `the Output window keeps running while Present is busy for a second (its longest pause was ${pause} ms)`);

await present.keyboard.press("ArrowRight");
check(await shows("Morning last words"), "→ moves Output to the next slide without Output being touched");
await present.keyboard.press("ArrowRight");
check(await shows("Evening first words"), "→ on an Item's last slide goes to the next Item's first slide, and Output follows");
await present.keyboard.press("ArrowLeft");
check(await shows("Morning last words"), "← on an Item's first slide goes back to the previous Item's last slide");
await present.keyboard.press("ArrowLeft");
await present.keyboard.press("ArrowLeft");
check(await shows("Morning first words"), "← stops at the first slide of the Set");
await present.getByText("Evening last words").first().click();
await present.keyboard.press("ArrowRight");
await present.waitForTimeout(800);
check(
  (await output.locator("body").innerText()).includes("Evening last words"),
  "→ stops at the last slide of the Set",
);

await present.getByRole("button", { name: "New", exact: true }).click();
await present.getByRole("menuitem", { name: "New Set", exact: true }).click();
await present.waitForURL((u) => u.searchParams.get("gathering") && u.searchParams.get("gathering") !== setA.id);
await present.getByPlaceholder("Search for an item").fill("amazing grace");
const pick = present.getByRole("group", { name: "Song lookup" }).getByRole("button").first();
await pick.waitFor({ timeout: 20000 });
await pick.click();
const opening = present.getByText("Amazing grace how sweet the sound").first();
await opening.waitFor({ timeout: 15000 });
await opening.click();
check(await shows("Amazing grace how sweet the sound"), "Output shows a second Set's song added through the search box, without Output being touched");
await present.keyboard.press("ArrowRight");
check(await shows("I once was lost but now am found"), "Output follows the second Set's next slide");
await present.keyboard.press("ArrowRight");
check(await shows("Twas grace that taught my heart to fear"), "Output follows the slide after that");
await present.screenshot({ path: `${out}output-follows-present.png` });
await output.screenshot({ path: `${out}output-follows-present-output.png` });
await browser.close();
