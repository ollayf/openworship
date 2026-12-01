import { test } from "node:test";
import assert from "node:assert/strict";
import { removeAccounts } from "../accounts.mjs";

const base = "https://app.test";
const supabaseUrl = "https://ref.supabase.test";

function world({ refuseDelete = false, signInGone = [], signInDeleteStatus = 200 } = {}) {
  const users = new Map();
  const groups = new Map();
  const calls = [];
  const add = (id, email) => users.set(id, { id, email });
  const group = (id, name, members) => groups.set(id, { id, name, members: new Map(members) });
  const tokenUser = (init) => users.get(init.headers.Authorization.replace("Bearer t-", ""));
  const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status });

  const fetch = async (url, init = {}) => {
    const method = init.method ?? "GET";
    const path = url.replace(base, "").replace(supabaseUrl, "supabase:");
    calls.push(`${method} ${path}`);
    if (path === "supabase:/auth/v1/admin/generate_link") {
      const { email } = JSON.parse(init.body);
      const user = [...users.values()].find((u) => u.email === email);
      if (!user || signInGone.includes(email)) return reply(404, { msg: "User not found" });
      return reply(200, { hashed_token: `h-${user.id}` });
    }
    if (path === "supabase:/auth/v1/verify") {
      return reply(200, { access_token: `t-${JSON.parse(init.body).token_hash.slice(2)}` });
    }
    if (path.startsWith("supabase:/auth/v1/admin/users/")) {
      if (signInDeleteStatus === 200) signInGone.push(users.get(path.split("/").pop())?.email);
      return reply(signInDeleteStatus, {});
    }
    const me = tokenUser(init);
    if (!me) return reply(401, { detail: "Not signed in" });
    if (method === "GET" && path === "/api/me") {
      const workspaces = [{ id: `p-${me.id}`, kind: "personal", name: "Personal", role: "owner" }];
      for (const g of groups.values()) if (g.members.has(me.id)) workspaces.push({ id: g.id, kind: "group", name: g.name, role: g.members.get(me.id) });
      return reply(200, { user: { id: me.id, email: me.email }, workspaces });
    }
    const members = path.match(/^\/api\/workspaces\/([^/]+)\/members(?:\/([^/]+))?$/);
    if (members) {
      const g = groups.get(members[1]);
      if (method === "GET") return reply(200, [...g.members].map(([user_id, role]) => ({ user_id, role })));
      if (g.members.get(me.id) !== "owner") return reply(403, { detail: "Only an Admin can remove members" });
      g.members.delete(members[2]);
      return reply(204);
    }
    if (method === "DELETE" && path === "/api/me") {
      const blocked = [...groups.values()].some((g) => g.members.get(me.id) === "owner" && g.members.size > 1);
      if (refuseDelete || blocked) return reply(400, { detail: "You own the group. Hand it to another member or remove its members first." });
      for (const [id, g] of groups) if (g.members.get(me.id) === "owner") groups.delete(id);
      for (const g of groups.values()) g.members.delete(me.id);
      users.delete(me.id);
      return reply(204);
    }
    return reply(404, {});
  };
  return { users, groups, calls, add, group, ctx: { fetch, base, supabaseUrl, publishableKey: "pk", adminHeaders: () => ({}) } };
}

const ada = { id: "ada", email: "ada@example.test" };
const ben = { id: "ben", email: "ben@example.test" };
const cy = { id: "cy", email: "cy@example.test" };

test("an Owner's other Members are removed before the account, and the sign-in goes last", async () => {
  const w = world();
  w.add("ada", ada.email);
  w.add("ben", ben.email);
  w.add("cy", cy.email);
  w.group("g1", "St Mary", [["ada", "owner"], ["ben", "member"], ["cy", "admin"]]);
  const result = await removeAccounts(w.ctx, [ada]);
  assert.deepEqual(result, { removed: 1, failed: [], keep: [] });
  assert.deepEqual(w.calls, [
    "POST supabase:/auth/v1/admin/generate_link",
    "POST supabase:/auth/v1/verify",
    "GET /api/me",
    "GET /api/workspaces/g1/members",
    "DELETE /api/workspaces/g1/members/ben",
    "DELETE /api/workspaces/g1/members/cy",
    "DELETE /api/me",
    "DELETE supabase:/auth/v1/admin/users/ada",
  ]);
  assert.equal(w.users.has("ada"), false);
  assert.equal(w.groups.size, 0);
});

test("a whole ledger is removed, Owners and Members alike", async () => {
  const w = world();
  w.add("ada", ada.email);
  w.add("ben", ben.email);
  w.group("g1", "St Mary", [["ada", "owner"], ["ben", "member"]]);
  w.group("g2", "Ben's band", [["ben", "owner"]]);
  const result = await removeAccounts(w.ctx, [ada, ben, ada]);
  assert.deepEqual(result, { removed: 2, failed: [], keep: [] });
  assert.equal(w.users.size, 0);
  assert.equal(w.groups.size, 0);
  assert.equal(w.calls.filter((c) => c === "DELETE /api/me").length, 2);
});

test("a refused app delete keeps the sign-in and the ledger line", async () => {
  const w = world({ refuseDelete: true });
  w.add("ada", ada.email);
  const result = await removeAccounts(w.ctx, [ada]);
  assert.equal(result.removed, 0);
  assert.deepEqual(result.keep, [ada]);
  assert.deepEqual(result.failed, ["ada@example.test (DELETE /me answered 400)"]);
  assert.equal(w.calls.some((c) => c.startsWith("DELETE supabase:")), false);
  assert.equal(w.users.has("ada"), true);
});

test("an account that cannot be signed in is reported and kept, and nothing is deleted", async () => {
  const w = world({ signInGone: [ada.email] });
  w.add("ada", ada.email);
  const result = await removeAccounts(w.ctx, [ada]);
  assert.deepEqual(result, { removed: 0, failed: ["ada@example.test (it could not be signed in)"], keep: [ada] });
  assert.equal(w.calls.some((c) => c.startsWith("DELETE")), false);
});

test("a sign-in that could not be deleted keeps the line so a later run retries", async () => {
  const w = world({ signInDeleteStatus: 500 });
  w.add("ada", ada.email);
  const result = await removeAccounts(w.ctx, [ada]);
  assert.deepEqual(result, { removed: 0, failed: ["ada@example.test (deleting the sign-in answered 500)"], keep: [ada] });
});

test("a network error on one account does not stop the others", async () => {
  const w = world();
  w.add("ada", ada.email);
  w.add("ben", ben.email);
  const fetch = w.ctx.fetch;
  w.ctx.fetch = async (url, init) => {
    if (url.endsWith("/api/me") && init?.headers?.Authorization === "Bearer t-ada") throw new Error("fetch failed");
    return fetch(url, init);
  };
  const result = await removeAccounts(w.ctx, [ada, ben]);
  assert.deepEqual(result, { removed: 1, failed: ["ada@example.test (fetch failed)"], keep: [ada] });
});
