const SIGN_IN_TRIES = 8;
const SIGN_IN_WAIT_MS = 15_000;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

export async function sessionFor(ctx, email) {
  for (let attempt = 1; ; attempt += 1) {
    const link = await ctx.fetch(`${ctx.supabaseUrl}/auth/v1/admin/generate_link`, {
      method: "POST",
      headers: ctx.adminHeaders(),
      body: JSON.stringify({ type: "magiclink", email }),
    });
    if (!link.ok) return null;
    const d = await link.json();
    const hash = d.hashed_token ?? d.properties?.hashed_token;
    if (!hash) return null;
    const r = await ctx.fetch(`${ctx.supabaseUrl}/auth/v1/verify`, {
      method: "POST",
      headers: { apikey: ctx.publishableKey, "Content-Type": "application/json" },
      body: JSON.stringify({ type: "magiclink", token_hash: hash }),
    });
    if (r.ok) return r.json();
    if (r.status !== 429 || attempt >= SIGN_IN_TRIES) return null;
    await (ctx.pause ?? pause)(SIGN_IN_WAIT_MS);
  }
}

export async function signInExists(ctx, id) {
  const r = await ctx.fetch(`${ctx.supabaseUrl}/auth/v1/admin/users/${id}`, { headers: ctx.adminHeaders() });
  if (r.status === 404) return false;
  if (!r.ok) throw new Error(`looking up the sign-in answered ${r.status}`);
  return true;
}

async function removeAccount(ctx, { id, email }) {
  if (!(await signInExists(ctx, id))) return null;
  const session = await sessionFor(ctx, email);
  if (!session?.access_token) return "it could not be signed in";
  const app = (method, path) =>
    ctx.fetch(`${ctx.base}/api${path}`, { method, headers: { Authorization: `Bearer ${session.access_token}` } });

  const me = await app("GET", "/me");
  if (!me.ok) return `GET /me answered ${me.status}`;
  const { user, workspaces } = await me.json();
  for (const ws of workspaces.filter((w) => w.kind === "group" && w.role === "owner")) {
    const list = await app("GET", `/workspaces/${ws.id}/members`);
    if (!list.ok) return `listing the Members of ${ws.name} answered ${list.status}`;
    for (const m of (await list.json()).filter((m) => m.user_id !== user.id)) {
      const r = await app("DELETE", `/workspaces/${ws.id}/members/${m.user_id}`);
      if (!r.ok && r.status !== 404) return `removing a Member of ${ws.name} answered ${r.status}`;
    }
  }

  const feedback = await app("DELETE", "/feedback");
  if (!feedback.ok) return `deleting its feedback answered ${feedback.status}`;
  const deleted = await app("DELETE", "/me");
  if (!deleted.ok) return `DELETE /me answered ${deleted.status}`;
  const signIn = await ctx.fetch(`${ctx.supabaseUrl}/auth/v1/admin/users/${id}`, {
    method: "DELETE",
    headers: ctx.adminHeaders(),
  });
  if (!signIn.ok && signIn.status !== 404) return `deleting the sign-in answered ${signIn.status}`;
  return null;
}

export async function removeAccounts(ctx, lines) {
  const seen = new Set();
  const failed = [];
  const keep = [];
  let removed = 0;
  for (const line of lines) {
    if (seen.has(line.id)) continue;
    seen.add(line.id);
    const why = await removeAccount(ctx, line).catch((e) => String(e?.message ?? e).slice(0, 120));
    if (why) {
      failed.push(`${line.email} (${why})`);
      keep.push(line);
    } else {
      removed += 1;
    }
  }
  return { removed, failed, keep };
}
