import { base, out, api, person, launch, signedInPage, btns, check } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";
const stamp = Date.now();
const ada = await person(`ada-${stamp}@example.test`, "Ada");
const ben = await person(`ben-${stamp}@example.test`, "Ben");
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, { kind: "song", title: "Grace Song", content: { slides: [{ id: "s1", kind: "lyric", lines: ["Grace line one"] }] } });
const browser = await launch();
const A = await signedInPage(browser, ada);
const page = A.page;

await page.goto(base + "/", { waitUntil: "networkidle" });
await page.getByRole("button", { name: /^personal/i }).first().click();

await page.locator("[role=menuitem]", { hasText: /new group|create/i }).first().click();
await page.waitForTimeout(600);
await page.screenshot({ path: out + "s4-new-group.png" });
await page.keyboard.type("St Mary");
await page.keyboard.press("Enter");
let me = await untilText(() => api("GET", "/me", ada.token), (m) => m.workspaces.some((w) => w.kind === "group" && w.name === "St Mary"));

await page.screenshot({ path: out + "s4-after-group.png" });
const group = me.workspaces.find((w) => w.kind === "group");
check(group?.name === "St Mary", "group created through the UI");
await page.getByRole("button", { name: /copy catalogue/i }).click();
const groupItems = await untilText(() => api("GET", `/workspaces/${group.id}/items`, ada.token), (items) => items.length === 1 && items[0].title === "Grace Song" && items[0].id !== song.id);
await page.getByText("Grace Song").first().waitFor({ timeout: 15000 }).catch(() => {});
check(groupItems.length === 1 && groupItems[0].title === "Grace Song" && groupItems[0].id !== song.id, "Copy catalogue made a separate copy in the group");
check((await page.getByText("Grace Song").count()) > 0, "group catalogue shows the copy");
await page.screenshot({ path: out + "s4-after-copy.png" });


if (!(await page.getByRole("button", { name: /invite link/i }).count())) {
  await page.getByRole("button", { name: /^manage$/i }).click();
  await page.getByRole("button", { name: /invite link/i }).first().waitFor({ timeout: 15000 }).catch(() => {});
}
await page.screenshot({ path: out + "s4-manage.png" });
await page.evaluate(() => {
  window.__copied = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async (t) => void window.__copied.push(t) },
  });
});
await page.getByRole("button", { name: /invite link/i }).first().click();
const copyNotice = page.getByRole("status").filter({ hasText: /link copied/i });
await copyNotice.waitFor({ timeout: 15000 }).catch(() => {});
const copiedLinks = await page.evaluate(() => window.__copied);
check((await copyNotice.count()) === 1 && copiedLinks.length === 1 && copiedLinks[0].includes("/join/"), "Create invite link says on screen that the link was copied");
const invites = await untilText(() => api("GET", `/workspaces/${group.id}/invitations`, ada.token), (list) => list.length === 1 && list[0].role === "member");
check(invites.length === 1 && invites[0].role === "member", "Create invite link made a member invitation");
await page.screenshot({ path: out + "s4-manage-invite.png" });
await page.keyboard.press("Escape");

const B = await signedInPage(browser, ben);
await B.page.goto(base + "/join/" + invites[0].code, { waitUntil: "networkidle" });
await B.page.waitForTimeout(1200);
await B.page.screenshot({ path: out + "s4-join.png" });
await B.page.getByRole("button", { name: /join/i }).last().click();
await B.page.getByText("Grace Song").first().waitFor({ timeout: 15000 }).catch(() => {});
check((await B.page.getByText("Grace Song").count()) > 0, "Ben joined and sees the group's catalogue");
const benMe = await api("GET", "/me", ben.token);
check(benMe.workspaces.some((w) => w.id === group.id && w.role === "member"), "Ben is a Member");
const benRow = (await B.page.locator("li", { hasText: "Grace Song" }).first().innerText()).toLowerCase();
check(/\bada\b/.test(benRow) && !benRow.includes(ben.email), "Ben sees Ada's name on the Group Item she added: " + benRow.replace(/\s+/g, " ").slice(0, 80));
const adaRow = (await page.locator("li", { hasText: "Grace Song" }).first().innerText()).toLowerCase();
check(/\byou\b/.test(adaRow), "Ada sees you on her own Group Item");

const gItem = groupItems[0];
await B.page.goto(`${base}/set/${gItem.id}`, { waitUntil: "networkidle" });
await page.goto(`${base}/set/${gItem.id}`, { waitUntil: "networkidle" });
await B.page.waitForTimeout(800);
await page.waitForTimeout(800);
const bt = B.page.locator("textarea:visible").first();
await bt.click(); await bt.press("End"); await B.page.keyboard.type(" from Ben");
await B.page.waitForTimeout(2000);
const at = page.locator("textarea:visible").first();
await at.click(); await at.press("End"); await page.keyboard.type(" from Ada");
await page.locator("[role=status]", { hasText: /someone else saved/i }).first().waitFor({ timeout: 15000 }).catch(() => {});
const notice = (await page.locator("[role=status]").allInnerTexts()).join(" ");
check(/someone else saved/i.test(notice), "stale save refused with a clear message: " + notice.slice(0, 90));
const after = await api("GET", `/items/${gItem.id}`, ada.token);
check(JSON.stringify(after.content).includes("from Ben") && !JSON.stringify(after.content).includes("from Ada"), "the newer save was kept, not overwritten");
await page
  .waitForFunction(() => [...document.querySelectorAll("textarea")].some((t) => t.checkVisibility() && t.value.includes("from Ben")), null, { timeout: 15000 })
  .catch(() => {});
check((await page.locator("textarea:visible").first().inputValue()).includes("from Ben"), "Ada editor now shows Ben version");
await page.screenshot({ path: out + "s4-conflict.png" });

await page.goto(base + "/", { waitUntil: "networkidle" });
await api("DELETE", `/items/${gItem.id}`, ada.token);
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(1000);
check((await page.getByText("Grace Song").count()) === 0, "deleted item leaves the catalogue");
await page.getByRole("button", { name: /^manage$/i }).click();
await page.waitForTimeout(600);
await page.getByText(/recently deleted/i).first().click().catch(()=>{});
await page.getByRole("button", { name: /^view$/i }).first().click().catch(()=>{});
await page.getByRole("button", { name: /restore/i }).first().waitFor({ timeout: 15000 }).catch(() => {});
await page.screenshot({ path: out + "s4-trash.png" });

await page.getByRole("button", { name: /restore/i }).first().click();
const restored = await untilText(() => api("GET", `/items/${gItem.id}`, ada.token).catch(() => null), (x) => !!x && !x.deleted_at);
check(!!restored && !restored.deleted_at, "Restore brought the item back");
await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
await page.getByText("Grace Song").first().waitFor({ timeout: 15000 }).catch(() => {});
check((await page.getByText("Grace Song").count()) > 0, "restored item back in the catalogue");

console.log("ADA ERRORS", JSON.stringify(page.errors));
console.log("BEN ERRORS", JSON.stringify(B.page.errors));
await browser.close();
