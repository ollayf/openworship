import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addViewers,
  anonymousId,
  isSignUp,
  mayRemoveViewer,
  readLedger,
  removeViewers,
  signUpAnswer,
  viewersInState,
  viewersInStorage,
} from "../viewers.mjs";

const supabaseUrl = "https://ref.supabase.test";
const origin = "https://app.test";
const A = "0b3c2f6e-1d2a-4c5b-8e9f-0a1b2c3d4e5f";
const B = "1c4d3a7f-2e3b-4d6c-9f0a-1b2c3d4e5f60";
const anon = (id) => ({ id, aud: "authenticated", role: "authenticated", email: "", phone: "", is_anonymous: true });
const person = (id) => ({ id, email: "ada@example.test", phone: "", is_anonymous: false });

test("only an anonymous user with no email or phone gives an id", () => {
  assert.equal(anonymousId(anon(A)), A);
  assert.equal(anonymousId({ ...anon(A), email: "ada@example.test" }), null);
  assert.equal(anonymousId({ ...anon(A), phone: "+15550100" }), null);
  assert.equal(anonymousId({ ...anon(A), is_anonymous: false }), null);
  assert.equal(anonymousId({ ...anon(A), is_anonymous: "true" }), null);
  assert.equal(anonymousId(person(A)), null);
  assert.equal(anonymousId(anon("not-an-id")), null);
  assert.equal(anonymousId(null), null);
});

test("only a successful anonymous sign-up answer from this Supabase is read", () => {
  assert.equal(isSignUp(supabaseUrl, "POST", `${supabaseUrl}/auth/v1/signup`), true);
  assert.equal(isSignUp(supabaseUrl, "POST", `${supabaseUrl}/auth/v1/signup?redirect_to=x`), true);
  assert.equal(isSignUp(supabaseUrl, "GET", `${supabaseUrl}/auth/v1/signup`), false);
  assert.equal(isSignUp(supabaseUrl, "POST", `${supabaseUrl}/auth/v1/token`), false);
  assert.equal(isSignUp(supabaseUrl, "POST", `https://other.supabase.test/auth/v1/signup`), false);
  assert.equal(isSignUp("", "POST", `/auth/v1/signup`), false);
  assert.equal(signUpAnswer(200, { access_token: "t", user: anon(A) }), A);
  assert.equal(signUpAnswer(200, { access_token: "t", user: person(A) }), null);
  assert.equal(signUpAnswer(422, { user: anon(A) }), null);
});

test("a page's stored viewer session gives its id, for this origin only", () => {
  const entry = (user) => ({ name: "ow-viewer-auth", value: JSON.stringify({ access_token: "t", user }) });
  const state = {
    origins: [
      { origin, localStorage: [entry(anon(A)), { name: "other", value: "{}" }] },
      { origin: "https://elsewhere.test", localStorage: [entry(anon(B))] },
    ],
  };
  assert.deepEqual(viewersInState(state, origin), [A]);
  assert.deepEqual(viewersInState({ origins: [{ origin, localStorage: [entry(person(A))] }] }, origin), []);
  assert.deepEqual(viewersInState(null, origin), []);
});

test("a browser profile's stored viewer sessions give their ids, for this origin only", () => {
  const record = (o, user) =>
    Buffer.concat([
      Buffer.from(`\u0001'_${o}\u0000\u0001ow-viewer-authà\u0001\u0001`, "latin1"),
      Buffer.from(JSON.stringify({ access_token: "a.b.c", refresh_token: "r", user }), "latin1"),
    ]);
  const bytes = Buffer.concat([
    Buffer.from("\u0000\u0001junk", "latin1"),
    record(origin, anon(A)),
    record("https://elsewhere.test", anon(B)),
    record(origin, person(B)),
    record(origin, anon(A)),
    Buffer.from(`_${origin}\u0000\u0001ow-viewer-auth\u0001{"user":{"id":"cut`, "latin1"),
  ]);
  assert.deepEqual(viewersInStorage(bytes, origin), [A]);
});

test("the ledger gains each anonymous sign-in once, beside the throwaway people", () => {
  const dir = mkdtempSync(join(tmpdir(), "ow-ledger-"));
  const ledger = join(dir, "accounts-dev.jsonl");
  writeFileSync(ledger, JSON.stringify({ id: "p1", email: "ada@example.test" }) + "\n");
  assert.equal(addViewers(ledger, [A, A.toUpperCase(), "not-an-id"]), 1);
  assert.equal(addViewers(ledger, [A, B]), 1);
  assert.equal(addViewers(ledger, []), 0);
  assert.deepEqual(readLedger(ledger), [
    { id: "p1", email: "ada@example.test" },
    { id: A, anonymous: true },
    { id: B, anonymous: true },
  ]);
  const fresh = join(dir, "new", "accounts-dev.jsonl");
  assert.equal(addViewers(fresh, [A]), 1);
  assert.equal(readFileSync(fresh, "utf8"), JSON.stringify({ id: A, anonymous: true }) + "\n");
});

test("an id may be removed only when the run listed it as anonymous and Supabase agrees", () => {
  assert.equal(mayRemoveViewer({ id: A, anonymous: true }, anon(A)), true);
  assert.equal(mayRemoveViewer({ id: A, anonymous: true }, person(A)), false);
  assert.equal(mayRemoveViewer({ id: A, anonymous: true }, { ...anon(A), email: "x@example.test" }), false);
  assert.equal(mayRemoveViewer({ id: A, anonymous: true }, { ...anon(A), is_anonymous: false }), false);
  assert.equal(mayRemoveViewer({ id: A, anonymous: true }, anon(B)), false);
  assert.equal(mayRemoveViewer({ id: A, anonymous: true, email: "" }, anon(A)), false);
  assert.equal(mayRemoveViewer({ id: A, email: "ada@example.test" }, anon(A)), false);
  assert.equal(mayRemoveViewer({ id: A }, anon(A)), false);
});

function world(users, { lookupStatus = 200, deleteStatus = 200 } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const method = init.method ?? "GET";
    const id = url.replace(`${supabaseUrl}/auth/v1/admin/users/`, "");
    calls.push(`${method} ${id}`);
    if (method === "GET") {
      if (lookupStatus !== 200) return new Response("{}", { status: lookupStatus });
      return users.has(id) ? new Response(JSON.stringify(users.get(id))) : new Response("{}", { status: 404 });
    }
    if (deleteStatus !== 200) return new Response("{}", { status: deleteStatus });
    users.delete(id);
    return new Response("{}");
  };
  return { calls, ctx: { fetch, supabaseUrl, adminHeaders: () => ({}) } };
}

test("a confirmed anonymous sign-in is removed once", async () => {
  const users = new Map([[A, anon(A)]]);
  const w = world(users);
  const result = await removeViewers(w.ctx, [{ id: A, anonymous: true }, { id: A, anonymous: true }]);
  assert.deepEqual(result, { removed: 1, failed: [], keep: [] });
  assert.deepEqual(w.calls, [`GET ${A}`, `DELETE ${A}`]);
  assert.equal(users.size, 0);
});

test("a sign-in with an email is never removed this way, and leaves the ledger", async () => {
  const users = new Map([[A, person(A)]]);
  const w = world(users);
  const result = await removeViewers(w.ctx, [{ id: A, anonymous: true }]);
  assert.equal(result.removed, 0);
  assert.deepEqual(result.keep, []);
  assert.match(result.failed[0], /left alone/);
  assert.deepEqual(w.calls, [`GET ${A}`]);
  assert.equal(users.has(A), true);
});

test("a line that is not a sign-in id is not even looked up", async () => {
  const w = world(new Map());
  const result = await removeViewers(w.ctx, [{ id: "../users", anonymous: true }]);
  assert.equal(result.removed, 0);
  assert.match(result.failed[0], /left alone/);
  assert.deepEqual(w.calls, []);
});

test("an id already gone is dropped quietly", async () => {
  const w = world(new Map());
  assert.deepEqual(await removeViewers(w.ctx, [{ id: A, anonymous: true }]), { removed: 0, failed: [], keep: [] });
  assert.deepEqual(w.calls, [`GET ${A}`]);
});

test("a failed lookup or delete keeps the line for the next clean-up", async () => {
  for (const opts of [{ lookupStatus: 500 }, { deleteStatus: 500 }]) {
    const users = new Map([[A, anon(A)]]);
    const w = world(users, opts);
    const result = await removeViewers(w.ctx, [{ id: A, anonymous: true }]);
    assert.equal(result.removed, 0);
    assert.deepEqual(result.keep, [{ id: A, anonymous: true }]);
    assert.match(result.failed[0], /answered 500/);
    assert.equal(users.has(A), true);
  }
});
