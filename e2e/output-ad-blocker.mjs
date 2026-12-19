import { api, base, check, launch, out, person, signedInPage, untilBody } from "./lib.mjs";

const ada = await person(`ada-blocker-${Date.now()}@example.test`, "Ada");
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
  kind: "song",
  title: "Blocked Song",
  content: {
    slides: [
      { id: "b1", kind: "lyric", section: "Verse 1", lines: ["Blocked first words"] },
      { id: "b2", kind: "lyric", section: "Verse 2", lines: ["Blocked last words"] },
    ],
  },
});
const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, {
  title: "Blocked Set",
  entries: [{ item_id: song.id }],
});

const browser = await launch();
const { ctx, page: present } = await signedInPage(browser, ada);
await ctx.addInitScript(() => {
  window.open = () => null;
});
await present.goto(`${base}/present?gathering=${set.id}`, { waitUntil: "networkidle" });
await present.getByText("Blocked first words").first().click();

const [output] = await Promise.all([
  ctx.waitForEvent("page", { timeout: 8000 }).catch(() => null),
  present.getByRole("button", { name: "Output", exact: true }).click(),
]);
check(output !== null, "with the window call cancelled, as an ad blocker does, pressing Output still opens Output");
if (output) {
  await output.waitForLoadState("domcontentloaded");
  await present.bringToFront();
  const shows = async (words) => {
    await untilBody(output, words);
    return (await output.locator("body").innerText()).includes(words);
  };
  check(new URL(output.url()).pathname === "/output", "it opens on /output");
  check(await shows("Blocked first words"), "the Output tab shows the live slide");
  await present.keyboard.press("ArrowRight");
  check(await shows("Blocked last words"), "the Output tab follows Present");
  check(await output.evaluate(() => window.opener === null), "the Output tab cannot reach back into Present");
  await output.screenshot({ path: `${out}output-ad-blocker.png` });
}
await browser.close();
