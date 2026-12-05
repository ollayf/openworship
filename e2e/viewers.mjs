import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const VIEWER_KEY = "ow-viewer-auth";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function anonymousId(user) {
  if (!user || typeof user !== "object") return null;
  if (user.is_anonymous !== true || user.email || user.phone) return null;
  return typeof user.id === "string" && uuid.test(user.id) ? user.id.toLowerCase() : null;
}

export function isSignUp(supabaseUrl, method, url) {
  return Boolean(supabaseUrl) && method === "POST" && url.split("?")[0] === `${supabaseUrl}/auth/v1/signup`;
}

export function signUpAnswer(status, body) {
  return status === 200 ? anonymousId(body?.user) : null;
}

const sessionId = (value) => {
  try {
    return anonymousId(JSON.parse(value)?.user);
  } catch {
    return null;
  }
};

export function viewersInState(state, origin) {
  return unique(
    (state?.origins ?? [])
      .filter((o) => o.origin === origin)
      .flatMap((o) => o.localStorage ?? [])
      .filter((e) => e.name === VIEWER_KEY)
      .map((e) => sessionId(e.value)),
  );
}

function objectAt(text, start) {
  let depth = 0;
  let quoted = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

export function viewersInStorage(bytes, origin) {
  const text = Buffer.from(bytes).toString("latin1");
  const key = `_${origin}\u0000\u0001${VIEWER_KEY}`;
  const ids = [];
  for (let at = text.indexOf(key); at >= 0; at = text.indexOf(key, at + key.length)) {
    const open = text.indexOf("{", at + key.length);
    if (open < 0 || open - (at + key.length) > 8) continue;
    const value = objectAt(text, open);
    if (value) ids.push(sessionId(value));
  }
  return unique(ids);
}

export function viewersInProfile(profile, origin) {
  const dir = join(profile, "Default", "Local Storage", "leveldb");
  if (!existsSync(dir)) return [];
  return unique(
    readdirSync(dir)
      .filter((f) => /\.(log|ldb)$/.test(f))
      .flatMap((f) => {
        try {
          return viewersInStorage(readFileSync(join(dir, f)), origin);
        } catch {
          return [];
        }
      }),
  );
}

export function readLedger(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

export function addViewers(file, ids) {
  const known = new Set(readLedger(file).filter((l) => l.anonymous).map((l) => l.id));
  const fresh = unique(ids.map((id) => anonymousId({ id, is_anonymous: true }))).filter((id) => !known.has(id));
  if (!fresh.length) return 0;
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, fresh.map((id) => JSON.stringify({ id, anonymous: true }) + "\n").join(""));
  return fresh.length;
}

export function mayRemoveViewer(line, user) {
  if (line?.anonymous !== true || "email" in line) return false;
  return anonymousId(user) === line.id;
}

export async function removeViewers(ctx, lines) {
  const seen = new Set();
  const failed = [];
  const keep = [];
  let removed = 0;
  for (const line of lines) {
    if (seen.has(line.id)) continue;
    seen.add(line.id);
    const why = await removeViewer(ctx, line).catch((e) => ({ retry: String(e?.message ?? e).slice(0, 120) }));
    if (why === "removed") removed += 1;
    else if (why?.retry) {
      failed.push(`anonymous sign-in ${line.id} (${why.retry})`);
      keep.push(line);
    } else if (why?.refused) failed.push(`anonymous sign-in ${line.id} (${why.refused})`);
  }
  return { removed, failed, keep };
}

async function removeViewer(ctx, line) {
  if (!uuid.test(line.id ?? "")) return { refused: "its id is not a sign-in id, so it was left alone" };
  const url = `${ctx.supabaseUrl}/auth/v1/admin/users/${line.id}`;
  const found = await ctx.fetch(url, { headers: ctx.adminHeaders() });
  if (found.status === 404) return null;
  if (!found.ok) return { retry: `looking up the sign-in answered ${found.status}` };
  if (!mayRemoveViewer(line, await found.json())) {
    return { refused: "Supabase does not call it an anonymous sign-in with no email, so it was left alone" };
  }
  const gone = await ctx.fetch(url, { method: "DELETE", headers: ctx.adminHeaders() });
  if (!gone.ok && gone.status !== 404) return { retry: `deleting the sign-in answered ${gone.status}` };
  return "removed";
}

function unique(ids) {
  return [...new Set(ids.filter(Boolean))];
}
