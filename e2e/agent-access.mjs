import { base, api, person, launch, signedInPage, check, untilBody } from "./lib.mjs";

const WAIT = { timeout: 15000 };

const VERSION = "2026-07-28";
const ada = await person(`agent-${Date.now()}@example.test`, "Ada Agent");

let n = 0;
async function rpc(secret, method, params = {}, extra = {}) {
  n += 1;
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${secret}`,
    "MCP-Protocol-Version": VERSION,
    "Mcp-Method": method,
    ...(method === "tools/call" ? { "Mcp-Name": params.name } : {}),
    ...extra,
  };
  const r = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: n, method, params }),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
}

async function rpcWithId(secret, id, method) {
  const r = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${secret}`,
      "MCP-Protocol-Version": VERSION,
      "Mcp-Method": method,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params: {} }),
  });
  return { status: r.status, body: await r.json() };
}

async function tool(secret, name, args = {}) {
  const r = await rpc(secret, "tools/call", { name, arguments: args });
  if (r.status !== 200 || !r.body.result) throw new Error(`${name}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.result;
}

async function ok(secret, name, args) {
  const result = await tool(secret, name, args);
  if (result.isError) throw new Error(`${name} refused: ${result.content[0].text}`);
  return result.structuredContent;
}

const made = await api("POST", "/agent-keys", ada.token, { workspace_id: ada.ws, name: "e2e" });
const secret = made.secret;
check(secret.startsWith("owk_") && !made.hint.includes(secret), "an Agent key is made and shown once");

const discover = await rpc(secret, "server/discover");
check(discover.status === 200 && discover.body.result.supportedVersions.includes(VERSION), "server/discover answers");
const listed = await rpc(secret, "tools/list");
check(listed.body.result.tools.length === 8, "eight tools are listed");
const legacy = await fetch(`${base}/api/mcp`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
});
check((await legacy.json()).result.protocolVersion === "2025-06-18", "an older client can initialize");
check((await fetch(`${base}/api/mcp`)).status === 405, "GET on the endpoint is refused with 405");

const overview = await ok(secret, "guide");
check(Object.keys(overview.kinds).length === 4, "guide lists the four kinds");

const song = await ok(secret, "create_item", {
  kind: "song",
  title: "Holy, Holy, Holy",
  content: {
    slides: [
      {
        id: "all",
        kind: "lyric",
        section: "Verse 1",
        lines: [
          "Holy, holy, holy! Lord God Almighty!",
          "Early in the morning our song shall rise to Thee",
          "Holy, holy, holy, merciful and mighty!",
          "God in three Persons, blessed Trinity!",
          "Holy, holy, holy! All the saints adore Thee",
          "Casting down their golden crowns around the glassy sea",
          "Cherubim and seraphim falling down before Thee",
          "Which wert, and art, and evermore shalt be",
          "Holy, holy, holy! Lord God Almighty!",
          "Early in the morning our song shall rise to Thee",
        ],
      },
    ],
  },
});
check(Object.keys(song.warnings).length === 1, "an overfull slide gets a warning");

const psalm = await ok(secret, "create_item", {
  kind: "scripture",
  scripture: { references: ["Psalm 23"], versions: ["KJV"] },
});
check(psalm.title === "Psalms 23 KJV" && psalm.slides === 6, "the server fetches a psalm and names it");

const message = await ok(secret, "create_item", {
  kind: "message",
  title: "The Good Shepherd",
  scripture: { versions: ["ESV"] },
  content: {
    slides: [
      { id: "s", kind: "point", pointType: "statement", lines: ["The Good Shepherd"] },
      { passage: "John 10:11" },
      { id: "b", kind: "point", pointType: "bullets", title: "He", lines: ["Knows", "Leads", "Lays down his life"] },
    ],
  },
});
check(message.slides === 3, "a message carries a fetched passage");

const extra = await ok(secret, "create_item", {
  kind: "song",
  title: "To delete",
  content: { slides: [{ id: "a", kind: "lyric", section: "Verse 1", lines: ["One line"] }] },
});

const set = await ok(secret, "create_set", {
  title: "Agent Sunday",
  items: [{ item_id: song.id, arrangement: ["Verse 1#0", "Verse 1#0"] }, { item_id: psalm.id }, { item_id: message.id }],
});
const viewed = await ok(secret, "view", { id: set.id });
check(viewed.entries.length === 3 && viewed.preview_url.includes("/preview/s"), "view shows the set and a Preview link");
check(viewed.entries[2].slides === 3 && !JSON.stringify(viewed).includes("John 10:11 ESV:"), "view of a set is compact: each item's slide count, not its words");
const messageText = (await tool(secret, "view", { id: message.id })).content[0].text;
check(messageText.includes("] John 10:11 ESV:"), "view of an item gives each slide in words");
check(viewed.entries[0].section_keys.join() === "Verse 1#0", "view of a set gives each item's section keys");

const songView = await ok(secret, "view", { id: song.id });
const shown = songView.item;
check(shown.content.slides.length === 1 && songView.slides[0].words.length > 0 && songView.slides[0].words.startsWith(shown.content.slides[0].lines[0]), "view of an item gives its words and full content in structuredContent too");
const all = shown.content.slides[0].lines;
shown.content.slides = [
  { id: "v1a", kind: "lyric", section: "Verse 1", lines: all.slice(0, 2) },
  { id: "v1b", kind: "lyric", section: "Verse 1", lines: all.slice(2, 4) },
  { id: "v2a", kind: "lyric", section: "Verse 2", lines: all.slice(4, 6) },
  { id: "v2b", kind: "lyric", section: "Verse 2", lines: all.slice(6, 8) },
];
const fixed = await ok(secret, "update_item", { id: song.id, version: shown.version, content: shown.content });
check(fixed.version === 2 && Object.keys(fixed.warnings).length === 0, "the agent fixes what it saw");
const stale = await tool(secret, "update_item", { id: song.id, version: 1, title: "Again" });
check(stale.isError && stale.content[0].text.includes("Someone else saved"), "a stale save is answered like the app's");

const browser = await launch();
const anon = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
await anon.goto(viewed.preview_url.replace(/^https?:\/\/[^/]+/, base), { waitUntil: "networkidle" });
await anon.getByTestId("preview-slide").first().waitFor(WAIT);
await untilBody(anon, "the lord is my shepherd", "the good shepherd", "holy, holy, holy");
check((await anon.getByTestId("preview-item").count()) === 3, "the Preview link opens without an account");
check((await anon.locator("body").innerText()).includes("The LORD is my shepherd"), "the Preview page draws the Slides");
const arranged = (await anon.getByTestId("preview-item").first().innerText()).toLowerCase();
check(arranged.includes("arrangement: verse 1, verse 1") && !arranged.includes("#0"), "the Preview page names sections as the app does");
await anon.goto(`${base}/preview/i${"0".repeat(32)}0000000001${"A".repeat(24)}`, { waitUntil: "networkidle" });
await anon.getByTestId("preview-problem").waitFor(WAIT);
check((await anon.getByTestId("preview-problem").innerText()).includes("isn't valid"), "an altered Preview link is refused");

const deleted = await tool(secret, "delete_item", { id: extra.id });
check(deleted.content[0].text.includes("in Settings, Recently deleted; you cannot restore it yourself"), "a deletion tells the agent only its person can restore it");
const trash = await api("GET", `/workspaces/${ada.ws}/trash/items`, ada.token);
check(trash.some((t) => t.id === extra.id), "a deleted item goes to Recently deleted");

const renamed = await tool(secret, "update_set", { id: set.id, version: 1, title: "Agent Monday" });
check(renamed.content[0].text.includes("kept for 30 days"), "an update tells the agent its person can undo it");
const follow = (url) => fetch(`${base}/api/public/follow/${url.split("/follow/")[1]}`);
const linked = await ok(secret, "update_set", { id: set.id, version: 2, set_link: "on" });
const following = await follow(linked.set_link.url);
check(linked.version === 2 && linked.set_link.on && following.status === 200 && (await following.json()).set.title === "Agent Monday", "an Agent switches a Set link on, and a Follower reads the Set without an account");
const unlinked = await ok(secret, "update_set", { id: set.id, version: 2, set_link: "off" });
const unfollowed = await follow(linked.set_link.url);
check(unlinked.set_link.on === false && unfollowed.status === 404 && (await unfollowed.json()).detail === "This set link is switched off", "the Agent switches the Set link off, and its address says it is switched off");
const relinked = await ok(secret, "update_set", { id: set.id, version: 2, set_link: "on" });
check(relinked.set_link.url !== linked.set_link.url && (await follow(relinked.set_link.url)).status === 200, "switched on again, the Set link has a new address");
const setLive = await api("POST", `/sets/${set.id}/live`, ada.token);
const keptLive = await tool(secret, "update_set", { id: set.id, version: 2, set_link: "off" });
check(keptLive.isError && keptLive.structuredContent.error.field === "set_link" && keptLive.content[0].text.includes("live on a Screen right now, so nothing was changed") && (await follow(relinked.set_link.url)).status === 200, "while the Set is live, the Agent cannot switch its Set link off");
await api("POST", `/live/${setLive.id}/end`, ada.token);
const edited = await api("GET", `/items/${song.id}`, ada.token);
await api("PUT", `/items/${song.id}`, ada.token, { title: "Holy (edited by Ada)", content: edited.content, version: edited.version });
const recent = await api("GET", `/agent-changes?workspace_id=${ada.ws}`, ada.token);
const updates = recent.filter((c) => c.action === "changed");
const setChange = updates.find((c) => c.target_kind === "set");
const songChange = updates.find((c) => c.target_kind === "item");
check(updates.length === 2 && setChange?.name === "Agent Monday" && songChange?.key_name === "e2e", "the agent's two updates are kept as recent changes");
const deletion = recent.find((c) => c.action === "deleted");
const linkChange = recent.find((c) => c.action === "link_on");
check(linkChange?.set_link_on === true && recent.filter((c) => c.action === "link_on").length === 2 && recent.some((c) => c.action === "link_off"), "each Set link switch is listed in recent changes");
check(recent.filter((c) => c.action === "made").length === 5 && deletion?.target_id === extra.id, "what the agent made and deleted is listed too");

const ben = await person(`agent-ben-${Date.now()}@example.test`, "Ben Agent");
const band = await api("POST", "/workspaces", ada.token, { name: "Agent Band" });
const invite = await api("POST", `/workspaces/${band.id}/invitations`, ada.token, { role: "admin" });
await api("POST", `/invitations/${invite.code}/accept`, ben.token);
const bens = await api("POST", "/agent-keys", ben.token, { workspace_id: band.id, name: "Ben's agent" });
check((await ok(bens.secret, "view")).workspace.name === "Agent Band", "an Admin's key works in the group");
const others = await api("GET", `/workspaces/${band.id}/agent-keys`, ada.token);
check(others.length === 1 && others[0].person_name === "Ben Agent" && !JSON.stringify(others).includes("@"), "the Owner's list names the key's person without an email");
const refused = await fetch(`${base}/api/workspaces/${band.id}/agent-keys`, { headers: { Authorization: `Bearer ${ben.token}` } });
check(refused.status === 403, "an Admin can't list other people's keys");

const { ctx: adaContext, page } = await signedInPage(browser, ada);
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.getByRole("button", { name: /^settings$/i }).first().waitFor(WAIT).catch(() => {});
const keys = await api("GET", "/agent-keys", ada.token);
check(keys[0]?.last_used_at, "Settings data shows when the key was last used");
const settings = page.getByRole("button", { name: /^settings$/i }).first();
if (await settings.count()) {
  await settings.click(WAIT);
  await page.getByRole("dialog").getByRole("button", { name: /^manage$/i }).click(WAIT);
  await page.getByTestId("agent-keys").waitFor(WAIT);
  await untilBody(page, "e2e");
  check((await page.getByTestId("agent-keys").innerText()).includes("e2e"), "Settings lists the key");
  await page.getByRole("button", { name: /make key/i }).click(WAIT);
  await page.getByTestId("new-key").waitFor(WAIT);
  await untilBody(page, "your new key", "Authorization: Bearer owk_");
  const newKey = (await page.getByTestId("new-key").innerText()).match(/owk_\S+/)?.[0] ?? "";
  check(newKey.startsWith("owk_"), "Settings shows a new key once");
  const museTab = page.getByRole("tab", { name: "Muse", exact: true });
  check((await museTab.getAttribute("aria-selected")) === "true", "Set up your agent opens on the Muse tab");
  const museMessage = await page.getByRole("button", { name: "Copy Muse message", exact: true }).locator("xpath=..").locator("pre").innerText();
  check(museMessage.includes(`${base}/api/mcp`) && museMessage.includes(`Authorization: Bearer ${newKey}`), "the Muse message carries this site's address and the new key");
  await page.getByRole("tab", { name: "Claude Code", exact: true }).click(WAIT);
  check((await page.locator("pre").allInnerTexts()).some((t) => t.includes("claude mcp add --transport http")), "Settings shows a Claude Code setup line");

  const group = page.getByTestId("group-agent-keys");
  await group.getByRole("button", { name: /switch off/i }).waitFor(WAIT);
  const groupText = (await group.innerText()).toLowerCase();
  check(groupText.includes("other people's keys in agent band") && groupText.includes("ben's agent") && groupText.includes("ben agent"), "the Owner sees an Admin's key under the group's name");
  await group.getByRole("button", { name: /switch off/i }).click(WAIT);
  const confirm = page.getByRole("alertdialog");
  await confirm.waitFor(WAIT);
  const confirmText = (await confirm.innerText()).toLowerCase();
  check(confirmText.includes("ben agent's key") && confirmText.includes("ben's agent") && confirmText.includes("can't be switched on again"), "switching off another person's key asks first, naming the person and the key");
  check((await rpc(bens.secret, "tools/list")).status === 200, "the key still works while the Owner is asked");
  await confirm.getByRole("button", { name: /switch off/i }).click(WAIT);
  await group.getByText(/no one else has a key/i).waitFor(WAIT);
  const stopped = await rpc(bens.secret, "tools/call", { name: "view", arguments: {} });
  check(stopped.status === 200 && stopped.body.result.isError && stopped.body.result.content[0].text.includes("has been switched off, so nothing was done"), "a key the Owner switches off stops working, and the agent is told so");

  const setRow = page.locator(`[data-change="${setChange.id}"]`);
  await setRow.waitFor(WAIT);
  const setRowText = (await setRow.innerText()).toLowerCase();
  check(setRowText.includes("agent monday (was agent sunday)") && setRowText.includes("e2e"), "Settings lists the agent's change with its key and the earlier name");
  await setRow.getByRole("button", { name: /^undo$/i }).click(WAIT);
  await setRow.getByText(/^undone$/i).waitFor(WAIT);
  check((await api("GET", `/sets/${set.id}`, ada.token)).title === "Agent Sunday", "Undo puts the set's name back");

  const songRow = page.locator(`[data-change="${songChange.id}"]`);
  await songRow.getByRole("button", { name: /^undo$/i }).click(WAIT);
  await songRow.getByText(/changed again after the agent's change\. undo anyway\?/i).waitFor(WAIT);
  check((await api("GET", `/items/${song.id}`, ada.token)).title === "Holy (edited by Ada)", "Undo asks first when the item was changed again");
  await songRow.getByRole("button", { name: /undo anyway/i }).click(WAIT);
  await songRow.getByText(/^undone$/i).waitFor(WAIT);
  const back = await api("GET", `/items/${song.id}`, ada.token);
  check(back.title === "Holy, Holy, Holy" && back.content.slides.length === 1 && back.content.slides[0].lines.length === 10, "Undo anyway puts the item back as it was before the agent's change");

  const madeRow = page.locator(`[data-change="${recent.find((c) => c.action === "made" && c.target_id === set.id).id}"]`);
  const madeText = (await madeRow.innerText()).toLowerCase();
  check(madeText.includes("made") && !madeText.includes("(was ") && (await madeRow.getByRole("button").count()) === 0, "a creation is listed by its title alone, not as a rename, and without a button");
  const linkRow = page.locator(`[data-change="${linkChange.id}"]`);
  check((await linkRow.innerText()).toLowerCase().includes("set link switched on"), "Settings lists the Set link the agent switched on");
  await linkRow.getByRole("button", { name: /^switch off$/i }).click(WAIT);
  await linkRow.getByText(/^switched off$/i).waitFor(WAIT);
  const ended = await follow(relinked.set_link.url);
  check(ended.status === 404 && (await ended.json()).detail === "This set link is switched off", "Switch off in Settings stops the Set link, and its address says so");
  const deletedRow = page.locator(`[data-change="${deletion.id}"]`);
  check((await deletedRow.innerText()).toLowerCase().includes("deleted"), "a deletion is listed as deleted");
  await deletedRow.getByRole("button", { name: /^restore$/i }).click(WAIT);
  await deletedRow.getByText(/^restored$/i).waitFor(WAIT);
  check((await api("GET", `/items/${extra.id}`, ada.token)).deleted_at === null, "Restore puts the deleted item back");

  const shownBefore = await page.getByTestId("new-key").innerText();
  await page.getByRole("button", { name: /make key/i }).click(WAIT);
  await page.waitForFunction((before) => document.querySelector("[data-testid=new-key]")?.innerText !== before, shownBefore, WAIT);
  const leave = page.getByRole("alertdialog");
  await page.keyboard.press("Escape");
  await leave.waitFor(WAIT);
  check((await leave.innerText()).toLowerCase().includes("won't be shown again"), "Escape asks before closing over a new key");
  await leave.getByRole("button", { name: /^cancel$/i }).click(WAIT);
  await leave.waitFor({ state: "detached", ...WAIT });
  await page.mouse.click(4, 4);
  await leave.waitFor(WAIT);
  await leave.getByRole("button", { name: /^cancel$/i }).click(WAIT);
  await leave.waitFor({ state: "detached", ...WAIT });
  check(await page.getByTestId("new-key").isVisible(), "a click outside asks too, and Cancel keeps the new key on show");
  await adaContext.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  await page.getByTestId("new-key").getByRole("button", { name: /copy key/i }).click(WAIT);
  await page.getByTestId("new-key").locator("svg.lucide-check").waitFor(WAIT);
  await page.keyboard.press("Escape");
  await page.getByTestId("new-key").waitFor({ state: "detached", ...WAIT });
  check((await leave.count()) === 0, "once the key is copied, Escape closes without asking");
  await page.keyboard.press("Escape");
} else {
  check(false, "Settings opens from the home page");
}

async function groupAgentAccess(who, role) {
  const { page: p } = await signedInPage(browser, who);
  await p.goto(base + "/", { waitUntil: "networkidle" });
  await p.getByRole("button", { name: /^personal/i }).first().click(WAIT);
  await p.locator("[role=menuitem]", { hasText: "Agent Band" }).click(WAIT);
  await p.getByRole("button", { name: /^manage$/i }).click(WAIT);
  const panel = p.getByRole("dialog");
  await panel.getByRole("button", { name: /leave group|delete group/i }).waitFor(WAIT);
  const row = panel.getByText(/^agent access$/i);
  if (role === "member") {
    check((await row.count()) === 0, "a plain Member's group dialog has no Agent access");
    return;
  }
  await row.waitFor(WAIT);
  await panel.getByRole("button", { name: /^manage$/i }).click(WAIT);
  const picked = p.getByRole("combobox", { name: "Workspace" });
  await picked.waitFor(WAIT);
  check((await picked.inputValue()) === band.id, `a Group's ${role} opens Agent access from the open Group, with the Group chosen`);
  await p.close();
}
await groupAgentAccess(ada, "Owner");
await groupAgentAccess(ben, "Admin");
const cy = await person(`agent-cy-${Date.now()}@example.test`, "Cy Agent");
const memberInvite = await api("POST", `/workspaces/${band.id}/invitations`, ada.token, { role: "member" });
await api("POST", `/invitations/${memberInvite.code}/accept`, cy.token);
await groupAgentAccess(cy, "member");

const newcomer = await person(`agent-new-${Date.now()}@example.test`, "New Agent");
for (const [layout, viewport] of [["desktop", undefined], ["phone", { width: 390, height: 844 }]]) {
  const { page: p } = await signedInPage(browser, newcomer, viewport);
  await p.goto(base + "/", { waitUntil: "networkidle" });
  if (layout === "desktop") {
    await p.getByRole("button", { name: /^settings$/i }).click(WAIT);
    await p.getByRole("dialog").getByRole("button", { name: /^manage$/i }).click(WAIT);
    await p.getByRole("button", { name: /make key/i }).waitFor(WAIT);
    check(true, "a new person with an empty library reaches Agent access from the first-time home");
  } else {
    await p.getByRole("link", { name: /^settings$/i }).click(WAIT);
    await p.waitForURL(/tab=settings/, WAIT);
    await p.getByRole("button", { name: /^sign out$/i }).waitFor(WAIT);
    check(true, "on the phone the first-time home opens the Settings tab");
  }
  await p.close();
}

const second = await api("POST", "/agent-keys", ben.token, { workspace_id: band.id, name: "Ben's second" });
check((await rpc(second.secret, "tools/list")).status === 200, "the Admin's new key works");
await api("PATCH", `/workspaces/${band.id}/members/${ben.me.user.id}`, ada.token, { role: "member" });
check((await rpc(second.secret, "tools/list")).status === 401, "a key stops when its person is no longer an Admin");
await api("PATCH", `/workspaces/${band.id}/members/${ben.me.user.id}`, ada.token, { role: "admin" });
check((await rpc(second.secret, "tools/call", { name: "view", arguments: {} })).body.result?.structuredContent?.error?.kind === "switched_off", "the old key stays off when its person is an Admin again");
check((await api("GET", "/agent-keys", ben.token)).length === 0, "the person no longer sees the old key");
const third = await api("POST", "/agent-keys", ben.token, { workspace_id: band.id, name: "Ben's third" });
check((await ok(third.secret, "view")).workspace.name === "Agent Band", "a new key works after being made an Admin again");
await api("DELETE", `/workspaces/${band.id}`, ada.token);

await api("DELETE", `/agent-keys/${made.id}`, ada.token);
const off = await rpc(secret, "tools/call", { name: "view", arguments: {} });
check(off.status === 200 && off.body.result.structuredContent.error.kind === "switched_off" && (await rpc(secret, "tools/list")).status === 401, "a switched-off key stops working: a tool call is told so, other calls get 401");

const offInit = await fetch(`${base}/api/mcp`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
});
check(offInit.status === 401 && (offInit.headers.get("www-authenticate") ?? "").includes('error="invalid_token"'), "a refused key gets a Bearer challenge");
const discovery = [
  "/.well-known/oauth-protected-resource/api/mcp",
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-authorization-server/api/mcp",
  "/.well-known/oauth-authorization-server",
  "/.well-known/openid-configuration/api/mcp",
  "/.well-known/openid-configuration",
];
const answered = [];
for (const path of discovery) {
  const r = await fetch(`${base}${path}`, { headers: { "MCP-Protocol-Version": "2025-06-18" } });
  const json = (r.headers.get("content-type") ?? "").includes("application/json");
  answered.push(`${path} ${r.status} ${json && (await r.json()).error}`);
}
const wrong = answered.filter((a) => !a.endsWith(" 404 not_found"));
check(wrong.length === 0, `OAuth discovery answers a JSON 404, not the app page${wrong.length ? `: ${wrong.join(", ")}` : ""}`);
const registered = await fetch(`${base}/register`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
  body: JSON.stringify({ client_name: "e2e", redirect_uris: ["http://localhost:1/cb"] }),
});
const registeredBody = (registered.headers.get("content-type") ?? "").includes("application/json") ? await registered.json() : {};
check(registered.status === 403 && (registeredBody.error_description ?? "").startsWith("This Agent key isn't valid or has been switched off."), "a sign-in attempt with a switched-off key is told why");
const elsewhere = await fetch(`${base}/no-such-page/register`, { headers: { Accept: "text/html" } });
check(elsewhere.status === 200 && (await elsewhere.text()).includes('id="root"'), "other unknown paths still open the app");
const foreign = await fetch(`${base}/api/mcp`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
  body: "{}",
});
check(foreign.status === 403 && (await foreign.json()).error?.message === "This origin may not call the agent endpoint", "a foreign origin is refused in words");
const huge = await fetch(`${base}/api/mcp`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: `{"jsonrpc": "2.0", "pad": "${"x".repeat(1024 * 1024)}"}`,
});
check(huge.status === 413 && (await huge.json()).error?.message?.includes("over 1 MB"), "a body over 1 MB is refused in words");
const nullId = await rpcWithId(third.secret, null, "tools/list");
check(nullId.status === 400 && nullId.body.error?.code === -32600, "a request with a null id is refused");
await browser.close();
