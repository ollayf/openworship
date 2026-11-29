import { readFileSync } from "node:fs";
import { launch, check } from "./lib.mjs";

const base = (process.argv[2] ?? process.env.OW_E2E_BASE ?? "https://openworship.vercel.app").replace(/\/$/, "");
const env = Object.fromEntries(
  readFileSync(new URL("../backend/.env.production", import.meta.url), "utf8")
    .split("\n")
    .map((l) => l.match(/^([A-Z_]+)=(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].trim()]),
);
for (const k of ["OW_SUPABASE_URL", "OW_SUPABASE_PUBLISHABLE_KEY", "OW_TEST_EMAIL", "OW_TEST_PASSWORD"]) {
  if (!env[k]) throw new Error(`${k} is missing from backend/.env.production`);
}
const supabase = new URL(env.OW_SUPABASE_URL).origin;
const ref = new URL(supabase).hostname.split(".")[0];
console.log(`Target: ${base}`);

const signIn = await fetch(`${supabase}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: env.OW_SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({ email: env.OW_TEST_EMAIL, password: env.OW_TEST_PASSWORD }),
});
check(signIn.ok, `test account signs in to Supabase (${signIn.status})`);
const session = await signIn.json();
const token = session.access_token;

const api = async (method, path, body, form) => {
  const r = await fetch(`${base}/api${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(form ? {} : { "Content-Type": "application/json" }) },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
};

const config = await (await fetch(`${base}/api/config`)).json();
check(config.signin === "supabase" && config.liveChannel === "supabase", "target runs on Supabase");
const me = await api("GET", "/me");
check(me.user.email === env.OW_TEST_EMAIL, "backend accepts the Supabase sign-in");
const ws = me.workspaces.find((w) => w.kind === "personal").id;

const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
const form = new FormData();
form.append("file", new Blob([readFileSync(new URL("./photo.png", import.meta.url))], { type: "image/png" }), "photo.png");
const upload = await api("POST", `/workspaces/${ws}/media`, null, form);
check(/[?&]s=/.test(upload.url), "upload returns a signed link");
const song = await api("POST", `/workspaces/${ws}/items`, {
  kind: "song",
  title: `Check song ${stamp}`,
  content: { slides: [{ id: "s1", kind: "lyric", section: "Verse 1", lines: ["Hosted check line one"] }] },
});
const pic = await api("POST", `/workspaces/${ws}/items`, {
  kind: "media",
  title: `Check picture ${stamp}`,
  content: { slides: [{ id: "p1", kind: "image", imageUrl: upload.url }] },
});
const set = await api("POST", `/workspaces/${ws}/sets`, {
  title: `Check set ${stamp}`,
  entries: [{ item_id: song.id }, { item_id: pic.id }],
});

const browser = await launch();
try {
  const opCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await opCtx.addInitScript(
    ([key, value]) => localStorage.setItem(key, value),
    [`sb-${ref}-auth-token`, JSON.stringify(session)],
  );
  const op = await opCtx.newPage();
  const opErrors = [];
  op.on("pageerror", (e) => opErrors.push(String(e).slice(0, 200)));
  await op.goto(`${base}/`, { waitUntil: "networkidle" });
  await op.waitForTimeout(2000);
  check((await op.locator("body").innerText()).includes(`Check set ${stamp}`), "operator's home page lists the new set");

  const live = await api("POST", `/sets/${set.id}/live`);
  const link = await api("PUT", `/sets/${set.id}/link`);
  const screenCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const screen = await screenCtx.newPage();
  await screen.goto(`${base}/screen/${live.screen_code}`, { waitUntil: "networkidle" });
  await screen.getByRole("button", { name: /close/i }).click().catch(() => {});
  await screen.waitForTimeout(4000);
  const text = async () => (await screen.locator("body").innerText()).replace(/\s+/g, " ").toLowerCase();

  const entry = (i) => set.entries[i].id;
  await api("PUT", `/live/${live.id}/state`, {
    seq: 1,
    state: { entryId: entry(0), setId: song.id, slideId: "s1" },
  });
  await screen.waitForTimeout(4000);
  check((await text()).includes("hosted check line one"), "screen shows the slide through Supabase Realtime");

  await api("PUT", `/live/${live.id}/state`, {
    seq: 2,
    state: { entryId: entry(1), setId: pic.id, slideId: "p1" },
  });
  await screen.waitForTimeout(5000);
  const shown = await screen.evaluate(async () => {
    const urls = [...document.querySelectorAll("*")]
      .map((el) => getComputedStyle(el).backgroundImage)
      .filter((b) => b.includes("/api/media/files/"))
      .map((b) => b.slice(b.indexOf("http"), b.lastIndexOf('"')));
    return Promise.all(
      urls.map(async (u) => {
        const r = await fetch(u);
        return {
          signed: /[?&]s=/.test(u),
          loaded: r.ok && (r.headers.get("content-type") ?? "").startsWith("image/"),
        };
      }),
    );
  });
  check(shown.some((i) => i.signed && i.loaded), "screen loads the uploaded picture through a signed link");

  const follower = await (await browser.newContext()).newPage();
  await follower.goto(`${base}/follow/${link.code}`, { waitUntil: "networkidle" });
  await follower.waitForTimeout(3000);
  check(
    (await follower.locator("body").innerText()).includes(`Check song ${stamp}`),
    "follower page shows the set without an account",
  );

  await api("POST", `/live/${live.id}/end`);
  await screen.waitForTimeout(4000);
  check((await text()).includes("ended"), "ending the session tells the screen");
  check(opErrors.length === 0, `operator page has no script errors ${JSON.stringify(opErrors)}`);
} finally {
  await browser.close();
  await api("DELETE", `/sets/${set.id}`).catch(() => {});
  await api("DELETE", `/items/${song.id}`).catch(() => {});
  await api("DELETE", `/items/${pic.id}`).catch(() => {});
  await api("POST", `/workspaces/${ws}/media/delete`, { url: upload.url }).catch(() => {});
}
