import { test } from "node:test";
import assert from "node:assert/strict";
import { removeAccounts } from "../accounts.mjs";

const base = "https://app.test";
const supabaseUrl = "https://ref.supabase.test";

function world({ refuseDelete = false, cannotSignIn = [], signInDeleteStatus = 200, signInLookupStatus = 200, feedbackDeleteStatus = 204, signInBusy = 0 } = {}) {
  const users = new Map();
  const signIns = new Map();
  const groups = new Map();
  const feedback = [];
  const calls = [];
  const pauses = [];
  let busy = signInBusy;
  const add = (id, email) => {
    users.set(id, { id, email });
    signIns.set(id, email);
  };
  const send = (id, message) => feedback.push({ user_id: id, message });
  const group = (id, name, members) => groups.set(id, { id, name, members: new Map(members) });
  const tokenUser = (init) => users.get(init.headers.Authorization.replace("Bearer t-", ""));
  const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status });

  const fetch = async (url, init = {}) => {
    const method = init.method ?? "GET";
    const path = url.replace(base, "").replace(supabaseUrl, "supabase:");
    calls.push(`${method} ${path}`);
    if (path === "supabase:/auth/v1/admin/generate_link") {
      const { email } = JSON.parse(init.body);
      const id = [...signIns].find(([, e]) => e === email)?.[0];
      if (!id) {
        signIns.set(`new-${email}`, email);
        return reply(200, { hashed_token: `h-new-${email}` });
      }
      if (cannotSignIn.includes(email)) return reply(500, { msg: "Unexpected failure" });
      return reply(200, { hashed_token: `h-${id}` });
    }
    if (path === "supabase:/auth/v1/verify") {
      if (busy > 0) {
        busy -= 1;
        return reply(429, { error_code: "over_request_rate_limit" });
      }
      return reply(200, { access_token: `t-${JSON.parse(init.body).token_hash.slice(2)}` });
    }
    if (path.startsWith("supabase:/auth/v1/admin/users/")) {
      const id = path.split("/").pop();
      if (method === "GET") {
        if (signInLookupStatus !== 200) return reply(signInLookupStatus, {});
        return reply(signIns.has(id) ? 200 : 404, {});
      }
      if (signInDeleteStatus !== 200) return reply(signInDeleteStatus, {});
      return reply(signIns.delete(id) ? 200 : 404, {});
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
    if (method === "DELETE" && path === "/api/feedback") {
      if (feedbackDeleteStatus !== 204) return reply(feedbackDeleteStatus, {});
      for (let i = feedback.length - 1; i >= 0; i--) if (feedback[i].user_id === me.id) feedback.splice(i, 1);
      return reply(204);
    }
    if (method === "DELETE" && path === "/api/me") {
      const blocked = [...groups.values()].some((g) => g.members.get(me.id) === "owner" && g.members.size > 1);
      if (refuseDelete || blocked) return reply(400, { detail: "You own the group. Hand it to another member or remove its members first." });
      for (const [id, g] of groups) if (g.members.get(me.id) === "owner") groups.delete(id);
      for (const g of groups.values()) g.members.delete(me.id);
      for (const f of feedback) if (f.user_id === me.id) f.user_id = null;
      users.delete(me.id);
      signIns.delete(me.id);
      return reply(204);
    }
    return reply(404, {});
  };
  const pause = async (ms) => {
    pauses.push(ms);
  };
  return { users, signIns, groups, feedback, calls, pauses, add, send, group, ctx: { fetch, base, supabaseUrl, publishableKey: "pk", adminHeaders: () => ({}), pause } };
}

const ada = { id: "ada", email: "ada@example.test" };
const ben = { id: "ben", email: "ben@example.test" };
const cy = { id: "cy", email: "cy@example.test" };

test("an Owner's other Members are removed, then its feedback, then the account and its sign-in", async () => {
  const w = world();
  w.add("ada", ada.email);
  w.add("ben", ben.email);
  w.add("cy", cy.email);
  w.group("g1", "St Mary", [["ada", "owner"], ["ben", "member"], ["cy", "admin"]]);
  const result = await removeAccounts(w.ctx, [ada]);
  assert.deepEqual(result, { removed: 1, failed: [], keep: [] });
  assert.deepEqual(w.calls, [
    "GET supabase:/auth/v1/admin/users/ada",
    "POST supabase:/auth/v1/admin/generate_link",
    "POST supabase:/auth/v1/verify",
    "GET /api/me",
    "GET /api/workspaces/g1/members",
    "DELETE /api/workspaces/g1/members/ben",
    "DELETE /api/workspaces/g1/members/cy",
    "DELETE /api/feedback",
    "DELETE /api/me",
    "DELETE supabase:/auth/v1/admin/users/ada",
  ]);
  assert.equal(w.users.has("ada"), false);
  assert.equal(w.signIns.has("ada"), false);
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

test("a throwaway account's feedback does not outlive the cleanup", async () => {
  const w = world();
  w.add("ada", ada.email);
  w.add("ben", ben.email);
  w.send("ada", "Love it");
  w.send("ada", "One more thing");
  w.send("ben", "From someone else");
  const result = await removeAccounts(w.ctx, [ada]);
  assert.deepEqual(result, { removed: 1, failed: [], keep: [] });
  assert.deepEqual(w.feedback, [{ user_id: "ben", message: "From someone else" }]);
});

test("feedback that could not be deleted keeps the account and the ledger line", async () => {
  const w = world({ feedbackDeleteStatus: 405 });
  w.add("ada", ada.email);
  w.send("ada", "Love it");
  const result = await removeAccounts(w.ctx, [ada]);
  assert.deepEqual(result, { removed: 0, failed: ["ada@example.test (deleting its feedback answered 405)"], keep: [ada] });
  assert.equal(w.calls.includes("DELETE /api/me"), false);
  assert.equal(w.users.has("ada"), true);
});

test("an account already deleted through the app is done, and no new sign-in is made for it", async () => {
  const w = world();
  w.add("ada", ada.email);
  w.add("ben", ben.email);
  w.users.delete("ada");
  w.signIns.delete("ada");
  const result = await removeAccounts(w.ctx, [ada, ben]);
  assert.deepEqual(result, { removed: 2, failed: [], keep: [] });
  assert.deepEqual(w.calls.slice(0, 2), ["GET supabase:/auth/v1/admin/users/ada", "GET supabase:/auth/v1/admin/users/ben"]);
  assert.equal(w.calls.filter((c) => c === "POST supabase:/auth/v1/admin/generate_link").length, 1);
  assert.equal(w.signIns.size, 0);
});

test("a sign-in that could not be looked up keeps the line and deletes nothing", async () => {
  const w = world({ signInLookupStatus: 500 });
  w.add("ada", ada.email);
  const result = await removeAccounts(w.ctx, [ada]);
  assert.deepEqual(result, { removed: 0, failed: ["ada@example.test (looking up the sign-in answered 500)"], keep: [ada] });
  assert.deepEqual(w.calls, ["GET supabase:/auth/v1/admin/users/ada"]);
});

test("an account that cannot be signed in is reported and kept, and nothing is deleted", async () => {
  const w = world({ cannotSignIn: [ada.email] });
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

test("a sign-in the limit refuses is tried again after a wait, and the account is removed", async () => {
  const w = world({ signInBusy: 2 });
  w.add("ada", ada.email);
  const result = await removeAccounts(w.ctx, [ada]);
  assert.deepEqual(result, { removed: 1, failed: [], keep: [] });
  assert.deepEqual(w.pauses, [15000, 15000]);
  assert.equal(w.calls.filter((c) => c === "POST supabase:/auth/v1/verify").length, 3);
  assert.equal(w.signIns.has("ada"), false);
});

test("a sign-in the limit keeps refusing is given up after eight tries, and the account is kept", async () => {
  const w = world({ signInBusy: 100 });
  w.add("ada", ada.email);
  const result = await removeAccounts(w.ctx, [ada]);
  assert.deepEqual(result, { removed: 0, failed: ["ada@example.test (it could not be signed in)"], keep: [ada] });
  assert.equal(w.pauses.length, 7);
  assert.equal(w.calls.filter((c) => c === "POST supabase:/auth/v1/verify").length, 8);
});
