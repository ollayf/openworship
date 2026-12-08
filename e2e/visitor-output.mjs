import { base, check, launch, out } from "./lib.mjs";

const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const present = await ctx.newPage();
await present.goto(`${base}/present`, { waitUntil: "networkidle" });
await present.getByRole("button", { name: "New", exact: true }).click();
await present.getByRole("menuitem", { name: "New Set", exact: true }).click();
await present.waitForURL(/gathering=/);
await present.getByPlaceholder("Search for an item").fill("amazing grace");
const pick = present.getByRole("group", { name: "Song lookup" }).getByRole("button").first();
await pick.waitFor({ timeout: 15000 });
await pick.click();
const thumbs = present.locator("main [style*='width']");
await thumbs.nth(1).waitFor({ timeout: 15000 });

const output = await ctx.newPage();
await output.goto(`${base}/output`, { waitUntil: "networkidle" });
await present.bringToFront();
await thumbs.nth(1).click();
const words = (await thumbs.nth(1).innerText()).replace(/^\d+\s*/, "").split("\n").map((l) => l.trim()).filter(Boolean)[0];
await output
  .waitForFunction((w) => document.body.innerText.includes(w), words, { timeout: 8000 })
  .catch(() => {});
check(
  (await output.locator("body").innerText()).includes(words),
  `a signed-out visitor's Output window shows the slide Present shows ("${words}")`,
);
await output.screenshot({ path: `${out}visitor-output.png` });

const later = await ctx.newPage();
await later.goto(`${base}/output`, { waitUntil: "networkidle" });
await later.waitForFunction((w) => document.body.innerText.includes(w), words, { timeout: 8000 }).catch(() => {});
check(
  (await later.locator("body").innerText()).includes(words),
  "an Output window opened later shows the visitor's current slide at once",
);
await thumbs.nth(2).click();
const next = (await thumbs.nth(2).innerText()).replace(/^\d+\s*/, "").split("\n").map((l) => l.trim()).filter(Boolean)[0];
await output.waitForFunction((w) => document.body.innerText.includes(w), next, { timeout: 8000 }).catch(() => {});
check((await output.locator("body").innerText()).includes(next), "the visitor's Output follows the next slide");
await browser.close();
