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
  items: [{ item_id: song.id }, { item_id: psalm.id }, { item_id: message.id }],
});
const viewed = await ok(secret, "view", { id: set.id });
check(viewed.entries.length === 3 && viewed.preview_url.includes("/preview/s"), "view shows the set and a Preview link");
check(viewed.entries[2].slides[1].words.startsWith("John 10:11 ESV:"), "view gives each slide in words");

const shown = (await ok(secret, "view", { id: song.id })).item;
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
await anon.goto(`${base}/preview/i${"0".repeat(32)}0000000001${"A".repeat(24)}`, { waitUntil: "networkidle" });
await anon.getByTestId("preview-problem").waitFor(WAIT);
check((await anon.getByTestId("preview-problem").innerText()).includes("isn't valid"), "an altered Preview link is refused");

await ok(secret, "delete_item", { id: extra.id });
const trash = await api("GET", `/workspaces/${ada.ws}/trash/items`, ada.token);
check(trash.some((t) => t.id === extra.id), "a deleted item goes to Recently deleted");

const { page } = await signedInPage(browser, ada);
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
  await untilBody(page, "your new key", "claude mcp add --transport http");
  check((await page.getByTestId("new-key").innerText()).includes("owk_"), "Settings shows a new key once");
  check((await page.locator("pre").allInnerTexts()).some((t) => t.includes("claude mcp add --transport http")), "Settings shows a Claude Code setup line");
} else {
  check(false, "Settings opens from the home page");
}

await api("DELETE", `/agent-keys/${made.id}`, ada.token);
const off = await rpc(secret, "tools/call", { name: "view", arguments: {} });
check(off.status === 401, "a switched-off key stops working");
await browser.close();
