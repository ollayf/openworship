import { base, out, api, person, launch, signedInPage, check } from "./lib.mjs";

const PHONE = { width: 390, height: 844 };
const ada = await person(`ada-lookup-${Date.now()}@example.test`, "Ada Lookup");
const mine = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, {
  kind: "song",
  title: "Amazing Grace Mine",
  content: { slides: [{ id: "a", kind: "lyric", section: "Verse 1", lines: ["Amazing grace"] }] },
});
const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, {
  title: "Lookup Sunday",
  entries: [{ item_id: mine.id }],
});

const entries = async () => {
  const row = await api("GET", `/sets/${set.id}`, ada.token);
  const items = await api("GET", `/workspaces/${ada.ws}/items`, ada.token);
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  return row.entries.map((e) => byId[e.item_id]);
};
const lastEntry = async (title) => {
  for (let i = 0; i < 20; i++) {
    const list = await entries();
    if (list.at(-1)?.title === title) return list.at(-1);
    await new Promise((r) => setTimeout(r, 500));
  }
  return (await entries()).at(-1);
};
const lrclib = (ctx, mode) =>
  ctx.route("https://lrclib.net/**", async (r) => {
    if (mode === "slow") await new Promise((res) => setTimeout(res, 12000));
    await r.abort().catch(() => {});
  });

const browser = await launch();

{
  const { ctx, page } = await signedInPage(browser, ada);
  await lrclib(ctx, "slow");
  await page.goto(base + "/", { waitUntil: "networkidle" });
  const card = page.locator("div.rounded-3xl", { hasText: "Lookup Sunday" }).first();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  const box = card.getByPlaceholder("Search for an item and add more!");
  await box.fill("amazing");
  await page.waitForTimeout(800);
  check(
    await card.getByRole("button", { name: "Amazing Grace Mine" }).first().isVisible(),
    "Set card: your Items show while the online lookup is still waiting",
  );
  check(
    await card.getByRole("button", { name: "New Song “amazing”", exact: true }).isVisible(),
    "Set card: New Song is the last row while the online lookup is still waiting",
  );
  await box.fill("zebra hymn");
  await card.getByRole("button", { name: "New Song “zebra hymn”", exact: true }).click();
  await page.waitForURL(/\/set\//, { timeout: 10000 }).catch(() => {});
  check(/\/set\//.test(page.url()), "Set card: New Song opens the editor");
  check((await lastEntry("zebra hymn"))?.title === "zebra hymn", "Set card: New Song is added to the end of the Set");
  await page.getByRole("link", { name: "Back", exact: true }).first().click();
  await page.waitForURL(base + "/", { timeout: 10000 }).catch(() => {});

  await box.waitFor({ timeout: 10000 }).catch(() => {});
  check(await box.isVisible(), "Set card: Back returns to the Set, still in edit mode");
  await box.fill("10,000 reasons");
  const result = card.getByRole("button", { name: "10,000 Reasons, Jonas Myrin, Matt Redman", exact: true });
  await result.waitFor({ timeout: 10000 }).catch(() => {});
  check(await result.isVisible(), "Set card: the built-in song list answers under your Items");
  const rows = await card.locator("div.absolute button").allInnerTexts();
  check(
    /^new song/i.test(rows.at(-1)?.trim() ?? "") && rows.findIndex((t) => t.includes("10,000 Reasons")) < rows.length - 1,
    `Set card: lookup results sit above New Song (${rows.map((t) => t.split("\n")[0]).join(" | ")})`,
  );
  await page.screenshot({ path: out + "lookup-set-card-desktop.png" });
  await result.click();
  await page.waitForURL(/\/set\//, { timeout: 10000 }).catch(() => {});
  const words = await page.locator("textarea").first().inputValue().catch(() => "");
  check(words.includes("Bless the") && words.includes("O my"), "Set card: the editor opens with the song's words");
  const made = await lastEntry("10,000 Reasons");
  check(made?.title === "10,000 Reasons", "Set card: the looked-up song is added to the end of the Set");
  check(
    made?.content?.chords?.key === "G" && made.content.slides.some((s) => s.lines.join(" ").includes("(D/F#)")),
    `Set card: the song keeps the built-in list's chords and key (${JSON.stringify(made?.content?.chords)})`,
  );
  check(
    JSON.stringify(made?.content?.chords) === JSON.stringify({ key: "G", display: "letters" }),
    `Set card: the looked-up song's chords show at once, with no switch saved (${JSON.stringify(made?.content?.chords)})`,
  );
  await page.getByRole("link", { name: "Back", exact: true }).first().click();
  await page.waitForURL(base + "/", { timeout: 10000 }).catch(() => {});
  await box.waitFor({ timeout: 10000 }).catch(() => {});
  await box.fill("10,000 reasons");
  await page.waitForTimeout(2500);
  check(
    (await card.getByRole("button", { name: "10,000 Reasons, Jonas Myrin, Matt Redman", exact: true }).count()) === 0 &&
      (await card.getByRole("button", { name: /^10,000 Reasons/ }).count()) === 1,
    "Set card: a lookup result named like one of your Items is hidden",
  );
  await ctx.close();
}

{
  const { ctx, page } = await signedInPage(browser, ada);
  await lrclib(ctx, "down");
  await page.goto(base + `/present?gathering=${set.id}`, { waitUntil: "networkidle" });
  const box = page.getByPlaceholder("Search for an item", { exact: true });
  await box.fill("blessed be your name");
  const result = page.getByRole("button", { name: "Blessed Be Your Name, Matt and Beth Redman", exact: true });
  await result.waitFor({ timeout: 10000 }).catch(() => {});
  check(
    await page.getByText("No items in your catalogue match", { exact: true }).isVisible(),
    "Present: no Items match, and it still says so",
  );
  check(await result.isVisible(), "Present: the built-in song list answers with lrclib down");
  check(
    await page.getByRole("button", { name: "New Song “blessed be your name”", exact: true }).isVisible(),
    "Present: New Song is offered with lrclib down",
  );
  await page.screenshot({ path: out + "lookup-present-desktop.png" });
  await result.click();
  await page.waitForTimeout(1000);
  check(/\/present\?gathering=/.test(page.url()), "Present: picking a lookup result stays in Present");
  const made = await lastEntry("Blessed Be Your Name");
  check(made?.title === "Blessed Be Your Name", "Present: the looked-up song is added to the end of the Set");
  await page.getByText("Blessed Be Your Name").first().waitFor({ timeout: 10000 }).catch(() => {});
  check(await page.getByText("Blessed Be Your Name").first().isVisible(), "Present: the new song shows in the Set");
  await ctx.close();
}

{
  const { ctx, page } = await signedInPage(browser, ada, PHONE);
  await lrclib(ctx, "down");
  await page.goto(base + `/present?gathering=${set.id}`, { waitUntil: "networkidle" });
  const box = page.getByPlaceholder("Search for an item to add");
  await box.click();
  await box.fill("how great is our god");
  const result = page.getByRole("button", { name: "How Great Is Our God, Jesse Reeves, Ed Cash, Chris Tomlin", exact: true });
  await result.waitFor({ timeout: 10000 }).catch(() => {});
  check(await result.isVisible(), "Phone: the built-in song list answers in the Set");
  check(
    await page.getByRole("button", { name: "New Song “how great is our god”", exact: true }).isVisible(),
    "Phone: New Song stays the last row",
  );
  await page.screenshot({ path: out + "lookup-phone.png" });
  await result.click();
  await page.waitForURL(/\/set\//, { timeout: 10000 }).catch(() => {});
  check(/\/set\//.test(page.url()), "Phone: picking a lookup result opens the editor");
  const made = await lastEntry("How Great Is Our God");
  check(made?.title === "How Great Is Our God", "Phone: the looked-up song is added to the end of the Set");
  await page.getByRole("link", { name: "Back", exact: true }).first().click();
  await page.waitForURL(/\/present\?gathering=/, { timeout: 10000 }).catch(() => {});
  check(page.url().includes(`gathering=${encodeURIComponent(set.id)}`), "Phone: Back returns to the Set");
  await ctx.close();
}

{
  const NOTE =
    "Not saved without an account. Your work is gone when you close or reload this page, or sign in later. Sign in first to keep it.";
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await lrclib(ctx, "down");
  const anon = await ctx.newPage();
  await anon.goto(base + "/", { waitUntil: "networkidle" });
  await anon.getByRole("button", { name: "New Item" }).first().click();
  await anon.getByRole("menuitem", { name: "New Song" }).click();
  await anon.waitForURL(/\/set\//, { timeout: 10000 }).catch(() => {});
  await anon.getByRole("link", { name: "Back", exact: true }).first().click();
  await anon.waitForURL(base + "/", { timeout: 10000 }).catch(() => {});
  await anon.getByRole("button", { name: "New", exact: true }).first().click();
  const box = anon.getByPlaceholder("Search for an item and add more!");
  await box.waitFor({ timeout: 10000 }).catch(() => {});
  if (!(await box.isVisible())) await anon.getByRole("button", { name: "Edit", exact: true }).first().click();
  await box.fill("10,000 reasons");
  const result = anon.getByRole("button", { name: "10,000 Reasons, Jonas Myrin, Matt Redman", exact: true });
  await result.waitFor({ timeout: 10000 }).catch(() => {});
  check(await result.isVisible(), "visitor: the song lookup answers in the Set card");
  await result.click();
  await anon.waitForURL(/\/set\//, { timeout: 10000 }).catch(() => {});
  const words = await anon.locator("textarea").first().inputValue().catch(() => "");
  check(words.includes("Bless the"), "visitor: the looked-up song opens in the editor with its words");
  const note = await anon.locator("p", { hasText: /^not saved without an account/i }).first().textContent({ timeout: 10000 }).catch(() => "");
  check(note === NOTE, "visitor: the editor still says the work is not saved");
  await ctx.close();
}

await browser.close();
