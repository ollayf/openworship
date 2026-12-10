import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

const stamp = () => Date.now().toString(36);
const VERSION = "2026-07-28";

async function rpc(page, secret, method, params = {}) {
  const origin = new URL(page.url()).origin;
  const r = await fetch(`${origin}/api/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${secret}`,
      "MCP-Protocol-Version": VERSION,
      "Mcp-Method": method,
      ...(method === "tools/call" ? { "Mcp-Name": params.name } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params }),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
}

async function tool(page, secret, name, args = {}) {
  const r = await rpc(page, secret, "tools/call", { name, arguments: args });
  expect(r.status).toBe(200);
  expect(r.body.result.isError ?? false).toBe(false);
  return r.body.result.structuredContent;
}

const accessDialog = (page) => page.getByRole("dialog", { name: "Agent access" });

async function openAgentAccess(page, uat) {
  await uat.open("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Account Settings" })
    .getByRole("button", { name: "Manage", exact: true })
    .click();
  await expect(accessDialog(page).getByText("Your keys")).toBeVisible();
  return accessDialog(page);
}

async function makeKey(page, name) {
  const d = accessDialog(page);
  await d.getByRole("textbox", { name: "Key name" }).fill(name);
  await d.getByRole("button", { name: "Make key", exact: true }).click();
  const shown = d.getByText(/^owk_[A-Za-z0-9_-]{20,}$/);
  await expect(shown).toBeVisible();
  return (await shown.innerText()).trim();
}

async function closeAccess(page) {
  await accessDialog(page).getByRole("button", { name: "Close", exact: true }).last().click();
  const confirm = page.getByRole("alertdialog", { name: "Close without copying the key?" });
  if (await confirm.isVisible().catch(() => false)) {
    await confirm.getByRole("button", { name: "Close", exact: true }).click();
  }
  await expect(accessDialog(page)).toHaveCount(0);
}

const keyRow = (page, name) => accessDialog(page).getByRole("listitem").filter({ hasText: name });

async function switchOff(page, name) {
  await keyRow(page, name).getByRole("button", { name: "Switch off", exact: true }).click();
  const done = page.waitForResponse(
    (r) => r.request().method() === "DELETE" && r.url().includes("/api/agent-keys/"),
  );
  await page
    .getByRole("alertdialog", { name: "Switch off this key?" })
    .getByRole("button", { name: "Switch off", exact: true })
    .click();
  expect((await done).ok()).toBe(true);
  await expect(keyRow(page, name)).toHaveCount(0);
}

async function switchOffIfOn(page, uat, name) {
  if (!name) return;
  try {
    if (!(await accessDialog(page).isVisible())) await openAgentAccess(page, uat);
    if (await keyRow(page, name).count()) await switchOff(page, name);
  } catch {
    await openAgentAccess(page, uat).catch(() => {});
    if (await keyRow(page, name).count()) await switchOff(page, name).catch(() => {});
  }
}

test("agent-access", async ({ page, uat }) => {
  test.setTimeout(90000);
  const name = `UAT key ${stamp()}`;
  let made = "";
  let key = "";
  try {
    await signIn(uat);
    await uat.act(
      "Open Settings, then Agent access, and make a key",
      page.getByRole("button", { name: "Settings", exact: true }),
      async () => {
        await openAgentAccess(page, uat);
        key = await makeKey(page, name);
        made = name;
      },
    );
    const d = accessDialog(page);
    await uat.check(
      "→ The key shows once, with its setup lines",
      d.getByText(/^owk_[A-Za-z0-9_-]{20,}$/),
      async (el) => {
        await expect(el).toHaveText(key);
        await expect(d.getByText("Your new key", { exact: true })).toBeVisible();
        await expect(d).toContainText("it is shown only once");
        await expect(d.getByRole("button", { name: "Copy key" })).toBeVisible();
        await expect(d).toContainText(`${new URL(page.url()).origin}/api/mcp`);
        await expect(d).toContainText(`Authorization: Bearer ${key}`);
      },
    );

    let listed = null;
    await uat.act(
      "Call the agent API's tools/list with the key, the way rpc() in e2e/agent-access.mjs does (curl from the project root to /api/mcp on this environment)",
      d.getByText(/^owk_[A-Za-z0-9_-]{20,}$/),
      async () => {
        listed = await rpc(page, key, "tools/list");
        await closeAccess(page);
        await openAgentAccess(page, uat);
      },
    );
    await uat.check(
      "→ The list of keys shows when the key was last used",
      keyRow(page, name),
      async (el) => {
        expect(listed.status).toBe(200);
        expect(listed.body.result.tools.length).toBeGreaterThan(0);
        await expect(el).toContainText(/Used just now/i);
        await expect(el).not.toContainText(/Never used/i);
      },
    );

    let refused = null;
    await uat.act(
      "Switch the key off, then call tools/list with it again",
      keyRow(page, name).getByRole("button", { name: "Switch off", exact: true }),
      async () => {
        await switchOff(page, name);
        made = "";
        refused = await rpc(page, key, "tools/list");
      },
    );
    await uat.check(
      "→ The call is refused",
      accessDialog(page).getByText("Your keys"),
      async () => {
        expect(refused.status).toBe(401);
        expect(refused.body.result).toBeUndefined();
        expect(refused.body.error.message).toMatch(/switched off|isn't valid/i);
      },
    );
  } finally {
    await switchOffIfOn(page, uat, made);
  }
});

test("agent-access~preview-link", async ({ page, uat, browser }, testInfo) => {
  test.setTimeout(90000);
  const id = stamp();
  const name = `UAT preview key ${id}`;
  const verse = `Preview verse ${id}`;
  const chorus = `Preview chorus ${id}`;
  let made = "";
  let ctx = null;
  let reader = null;
  try {
    await signIn(uat);
    await uat.act(
      "Make a key, ask the agent API for a Preview link the way e2e/agent-access.mjs does, and open it in a separate signed-out session",
      page.getByRole("button", { name: "Settings", exact: true }),
      async () => {
        await openAgentAccess(page, uat);
        const key = await makeKey(page, name);
        made = name;
        const song = await tool(page, key, "create_item", {
          kind: "song",
          title: `UAT Preview Song ${id}`,
          content: {
            slides: [
              { id: "v1", kind: "lyric", section: "Verse 1", lines: [verse] },
              { id: "c1", kind: "lyric", section: "Chorus", lines: [chorus] },
            ],
          },
        });
        const set = await tool(page, key, "create_set", {
          title: `UAT Preview Set ${id}`,
          items: [{ item_id: song.id }],
        });
        const viewed = await tool(page, key, "view", { id: set.id });
        const link = new URL(viewed.preview_url);
        expect(link.pathname).toMatch(/^\/preview\//);
        const use = testInfo.project.use || {};
        ctx = await browser.newContext({
          viewport: use.viewport,
          deviceScaleFactor: use.deviceScaleFactor,
          isMobile: use.isMobile,
          hasTouch: use.hasTouch,
          userAgent: use.userAgent,
        });
        reader = await ctx.newPage();
        await reader.goto(new URL(link.pathname + link.search, page.url()).href);
      },
    );
    await uat.check(
      "→ The Preview link draws the slides",
      reader.getByTestId("preview-slide"),
      async (el) => {
        await expect(el).toBeVisible({ timeout: 15000 });
        const slides = reader.getByTestId("preview-slide");
        await expect(slides).toHaveCount(2);
        await expect(slides.nth(0)).toContainText(verse, { ignoreCase: true });
        await expect(slides.nth(1)).toContainText(chorus, { ignoreCase: true });
      },
    );
  } finally {
    if (ctx) await ctx.close().catch(() => {});
    await switchOffIfOn(page, uat, made);
  }
});

test("agent-access~muse-first", async ({ page, uat }) => {
  test.setTimeout(90000);
  const name = `UAT muse key ${stamp()}`;
  let made = "";
  try {
    await signIn(uat);
    await uat.act(
      "Open Settings, then Agent access",
      page.getByRole("button", { name: "Settings", exact: true }),
      () => openAgentAccess(page, uat),
    );
    const d = accessDialog(page);
    await uat.check(
      "→ Set up your agent opens on a Muse tab, first, ahead of Claude Code, Codex, Claude Desktop and Cursor",
      d.getByRole("tablist"),
      async (el) => {
        await expect(d.getByText("Set up your agent")).toBeVisible();
        await expect(el.getByRole("tab")).toHaveText([
          "Muse",
          "Claude Code",
          "Codex",
          "Claude Desktop",
          "Cursor",
        ]);
        await expect(el.getByRole("tab", { name: "Muse" })).toHaveAttribute(
          "aria-selected",
          "true",
        );
      },
    );

    let key = "";
    await uat.act(
      "Make a key and look at the Muse tab",
      d.getByRole("button", { name: "Make key", exact: true }),
      async () => {
        key = await makeKey(page, name);
        made = name;
      },
    );
    const message = d.getByText(/^Please connect to OpenWorship/);
    await uat.check(
      "→ It gives a message to paste into Muse's chat that carries the connector's address and the new key, with a Copy button, and asks for no connector address field",
      message,
      async (el) => {
        await expect(d.getByRole("tab", { name: "Muse" })).toHaveAttribute("aria-selected", "true");
        await expect(el).toContainText(`${new URL(page.url()).origin}/api/mcp`);
        await expect(el).toContainText(`Authorization: Bearer ${key}`);
        await expect(d.getByRole("button", { name: "Copy Muse message" })).toBeVisible();
        await expect(d.getByRole("textbox")).toHaveCount(1);
        await expect(d.getByRole("textbox", { name: "Key name" })).toBeVisible();
        await expect(d.getByRole("textbox", { name: /address|url|connector/i })).toHaveCount(0);
      },
    );
  } finally {
    await switchOffIfOn(page, uat, made);
  }
});

test("agent-access~no-link-switch", async ({ page, uat }) => {
  test.setTimeout(90000);
  const name = `UAT tools key ${stamp()}`;
  let made = "";
  let listed = null;
  try {
    await signIn(uat);
    await uat.act(
      "Make a key, then call the agent API's tools/list with it, the way rpc() in e2e/agent-access.mjs does (curl from the project root to /api/mcp on this environment)",
      page.getByRole("button", { name: "Settings", exact: true }),
      async () => {
        await openAgentAccess(page, uat);
        const key = await makeKey(page, name);
        made = name;
        listed = await rpc(page, key, "tools/list");
      },
    );
    await uat.check(
      "→ No tool, and no option of a tool, switches a Set's link on or off or hands out a Sheet link or Projection link",
      accessDialog(page).getByText(/^owk_[A-Za-z0-9_-]{20,}$/),
      async () => {
        expect(listed.status).toBe(200);
        const tools = listed.body.result.tools;
        expect(tools.length).toBeGreaterThan(0);
        const names = [];
        const walk = (schema) => {
          if (!schema || typeof schema !== "object") return;
          for (const [k, v] of Object.entries(schema.properties || {})) {
            names.push(k);
            walk(v);
          }
          walk(schema.items);
          for (const k of ["anyOf", "oneOf", "allOf"]) for (const s of schema[k] || []) walk(s);
        };
        for (const t of tools) {
          names.push(t.name);
          walk(t.inputSchema);
        }
        const banned = /link|share|sheet|projection|live|public/i;
        expect(names.filter((n) => banned.test(n))).toEqual([]);
        const text = JSON.stringify(tools);
        expect(text).not.toMatch(/sheet[ _-]?link|projection[ _-]?link|set[ _-]?link/i);
        expect(text).not.toMatch(/switch(es)? (a |the )?(set'?s? )?link|link (on|off)/i);
      },
    );
  } finally {
    await switchOffIfOn(page, uat, made);
  }
});
