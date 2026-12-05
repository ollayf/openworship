import { launch, check, base, root, target, untilBody } from "./lib.mjs";
import { loadEnv } from "./target.mjs";
import { createClient } from "../frontend/node_modules/@supabase/supabase-js/dist/index.mjs";

const env = loadEnv(target, root);

const get = (path, headers = {}) => fetch(`${base}${path}`, { headers });

const config = await (await get("/api/config")).json();
check(config.signin === "supabase" && config.liveChannel === "supabase", "the app runs on Supabase");
for (const k of ["OW_SUPABASE_URL", "OW_SUPABASE_PUBLISHABLE_KEY"]) {
  if (!env[k]) throw new Error(`${k} is missing from ${target.envFile}`);
}
check(
  new URL(config.supabaseUrl).origin === new URL(env.OW_SUPABASE_URL).origin,
  `the app uses the Supabase project named in ${target.envFile}`,
);
check(
  config.supabasePublishableKey === env.OW_SUPABASE_PUBLISHABLE_KEY,
  `the app uses the publishable key in ${target.envFile}`,
);
check(config.providers.includes("google"), `Google sign-in is offered (${config.providers.join(", ")})`);
check((await get("/api/dev/people")).status === 404, "the test sign-in is switched off");
check((await get("/api/me")).status === 401, "the API refuses a caller without an account");
check((await get("/api/maintenance/purge")).status === 401, "the nightly cleanup refuses a caller without the secret");

const stranger = createClient(env.OW_SUPABASE_URL, env.OW_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false },
});
const publicChannel = await new Promise((done) => {
  const timer = setTimeout(() => done("no answer in 10s"), 10000);
  stranger
    .channel(`deployed-check-${Date.now()}`, { config: { private: false } })
    .subscribe((status, err) => {
      if (!["SUBSCRIBED", "CHANNEL_ERROR", "TIMED_OUT"].includes(status)) return;
      clearTimeout(timer);
      done(`${status}${err ? `: ${String(err.message || err).slice(0, 120)}` : ""}`);
    });
});
await stranger.removeAllChannels();
check(
  publicChannel.startsWith("CHANNEL_ERROR") && /private/i.test(publicChannel),
  `Realtime refuses a public channel to a stranger (${publicChannel})`,
);

const browser = await launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const writes = [];
  await ctx.route("**/*", (route) => {
    const method = route.request().method();
    if (["GET", "HEAD", "OPTIONS"].includes(method)) return route.continue();
    writes.push(`${method} ${route.request().url().slice(0, 120)}`);
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  for (const path of ["/", "/about", "/legal", "/updates", "/login"]) {
    const res = await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => document.body.innerText.trim().length > 0, null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1000);
    const text = (await page.locator("body").innerText()).trim();
    check(res?.ok() && text.length > 0, `${path} renders (${res?.status()})`);
  }
  await untilBody(page, "google");
  const login = await page.locator("body").innerText();
  check(!/Ada Operator|Ben Member|Cy Admin/.test(login), "the login page shows no test people");
  check(/google/i.test(login), "the login page offers Google");
  check(errors.length === 0, `the pages have no script errors ${JSON.stringify(errors)}`);
  check(writes.length === 0, `the pages sent nothing that writes ${JSON.stringify(writes)}`);
} finally {
  await browser.close();
}
