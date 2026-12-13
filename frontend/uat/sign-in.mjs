export const COMPUTER = {
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  isMobile: false,
  hasTouch: false,
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0",
};

const DEBOUNCE_MS = 500;
const QUIET_MS = 300;
const GIVE_UP_MS = 20000;
const saves = new WeakMap();

const isSave = (request) =>
  request.method() !== "GET" && new URL(request.url()).pathname.startsWith("/api/");

function watchSaves(page) {
  if (saves.has(page)) return;
  const seen = { open: new Set(), last: 0 };
  saves.set(page, seen);
  const done = (request) => {
    if (seen.open.delete(request)) seen.last = Date.now();
  };
  page.on("request", (request) => {
    if (isSave(request)) seen.open.add(request);
  });
  page.on("requestfinished", done);
  page.on("requestfailed", done);
}

export async function saved(page) {
  watchSaves(page);
  const seen = saves.get(page);
  const until = Date.now() + GIVE_UP_MS;
  await page.waitForTimeout(DEBOUNCE_MS);
  while (Date.now() < until && (seen.open.size > 0 || Date.now() - seen.last < QUIET_MS)) {
    await page.waitForTimeout(100);
  }
}

function leaveOnlyWhenSaved(page) {
  if (saves.has(page)) return;
  watchSaves(page);
  for (const leave of ["goto", "reload"]) {
    const real = page[leave].bind(page);
    page[leave] = async (...args) => {
      await saved(page);
      return real(...args);
    };
  }
}

async function signedIn(page) {
  await page.waitForURL((u) => !u.pathname.startsWith("/auth/"), { timeout: 30000 });
  const at = new URL(page.url());
  const refused = at.pathname === "/login" ? at.searchParams.get("error") : null;
  if (refused) throw new Error(`the sign-in was refused: ${refused}`);
  leaveOnlyWhenSaved(page);
}

export async function signIn(uat, n = 0, page = uat.page) {
  const who = await uat.signIn(n, page);
  await signedIn(page);
  return who;
}

export async function newPerson(uat, n = 1) {
  const page = await uat.newPerson(n);
  await signedIn(page);
  return page;
}
