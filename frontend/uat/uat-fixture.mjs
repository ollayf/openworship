import { test as base, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export { expect };

const FORMAT = 1;
const firstLine = (s) => {
  const lines = String(s || '').replace(/\u001b\[[0-9;]*m/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return 'it failed';
  const detail = lines.filter((l) => /^(Expected|Received)( string| value| pattern)?:/.test(l)).slice(0, 2);
  return [lines[0].replace(/^Error:\s*/, ''), ...detail].join(' · ');
};
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

function config() {
  const runDir = process.env.UAT_RUN_DIR;
  if (!runDir) throw new Error('UAT_RUN_DIR is not set: run scripted Cases through `uat scripts`, not npx playwright directly');
  return {
    runDir,
    reason: process.env.UAT_REASON || 'first',
    root: process.env.UAT_PROJECT_ROOT || process.cwd(),
    signIn: JSON.parse(process.env.UAT_SIGN_IN || '{"method":"none"}'),
    accounts: JSON.parse(process.env.UAT_ACCOUNTS || '[[]]'),
    workers: Number(process.env.UAT_WORKERS || 1),
  };
}

function keyOf(testInfo) {
  const [c, e] = testInfo.title.split('~');
  return e ? `${c}~${e}@${testInfo.project.name}` : `${c}@${testInfo.project.name}`;
}

function nextAttempt(resultsDir, fileKey) {
  let n = 0;
  if (fs.existsSync(resultsDir)) {
    for (const f of fs.readdirSync(resultsDir)) {
      const m = f.match(/^(.+)#(\d+)\.json$/);
      if (m && m[1] === fileKey) n = Math.max(n, Number(m[2]));
    }
  }
  return n + 1;
}

class Uat {
  constructor({ page, browser, testInfo, cfg }) {
    this.page = page;
    this.browser = browser;
    this.testInfo = testInfo;
    this.cfg = cfg;
    this.key = keyOf(testInfo);
    this.fileKey = this.key.replace(/\//g, '_');
    this.attempt = nextAttempt(path.join(cfg.runDir, 'results'), this.fileKey);
    this.frames = [];
    this.lastAction = null;
    this.issue = null;
    this.started = new Date().toISOString();
    this.slot = 0;
    this.extraContexts = [];
  }

  async shot(kind, caption, locators = [], note = null, page = this.page) {
    const n = String(this.frames.length + 1).padStart(2, '0');
    const rel = path.join('shots', `${this.fileKey}#${this.attempt}`, `${n}.png`);
    const abs = path.join(this.cfg.runDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    for (const loc of locators) await loc.first().scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
    const vv = await page.evaluate(() => ({ s: visualViewport.scale, x: visualViewport.offsetLeft, y: visualViewport.offsetTop })).catch(() => ({ s: 1, x: 0, y: 0 }));
    const boxes = [];
    for (const loc of locators) {
      const b = await loc.first().boundingBox({ timeout: 2000 }).catch(() => null);
      boxes.push(b ? {
        x: Math.round((b.x - vv.x) * vv.s), y: Math.round((b.y - vv.y) * vv.s),
        width: Math.round(b.width * vv.s), height: Math.round(b.height * vv.s),
      } : { found: false });
    }
    await page.screenshot({ path: abs });
    const size = page.viewportSize() || await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    const scale = await page.evaluate(() => devicePixelRatio).catch(() => 1);
    this.frames.push({ image: rel, css_size: size, scale, caption, kind, boxes, ...(note ? { note } : {}) });
  }

  async open(where, page = this.page) {
    await page.goto(where);
  }

  async act(caption, locator, fn) {
    this.lastAction = caption;
    await this.shot('action', caption, [locator], null, locator.page());
    if (fn) await fn(locator.first());
    else await locator.first().click();
  }

  async check(caption, locator, fn) {
    try {
      if (fn) await fn(locator.first());
      else await expect(locator.first()).toBeVisible();
      await this.shot('check', caption, [locator], null, locator.page());
    } catch (e) {
      const happened = firstLine(e.message);
      this.issue = { did: this.lastAction || 'Opened the page', happened, expected: caption };
      await this.shot('issue', caption, [locator], happened, locator.page()).catch(() => {});
      throw e;
    }
  }

  account(n = 0) {
    const mine = this.cfg.accounts[this.slot] || [];
    if (!mine[n]) throw new Error(`no account ${n + 1} for this slot: the plan gave ${mine.length}`);
    return mine[n];
  }

  async signIn(n = 0, page = this.page) {
    const si = this.cfg.signIn;
    if (si.method === 'none') throw new Error('this environment signs nobody in');
    const who = this.account(n);
    if (si.method === 'test-people') {
      await page.goto(si.path);
      await page.getByText(who, { exact: false }).first().click();
      await page.waitForURL((u) => !u.pathname.startsWith(si.path), { timeout: 15000 });
      return who;
    }
    const name = who.split('@')[0];
    const cmd = si.command.replaceAll('{email}', shq(who)).replaceAll('{name}', shq(name));
    const out = execFileSync('/bin/sh', ['-c', cmd], { cwd: this.cfg.root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 });
    const link = out.split('\n').map((l) => l.trim()).filter((l) => /^https?:\/\//.test(l)).pop();
    if (!link) throw new Error('the sign-in command printed no link');
    await page.goto(link);
    await page.waitForLoadState('domcontentloaded');
    return who;
  }

  async newPerson(n = 1) {
    const use = this.testInfo.project.use || {};
    const ctx = await this.browser.newContext({
      baseURL: use.baseURL, viewport: use.viewport, deviceScaleFactor: use.deviceScaleFactor,
      isMobile: use.isMobile, hasTouch: use.hasTouch, userAgent: use.userAgent,
    });
    this.extraContexts.push(ctx);
    const page = await ctx.newPage();
    await this.signIn(n, page);
    return page;
  }

  async finish() {
    const ti = this.testInfo;
    let status = ti.status === 'passed' ? 'pass' : 'issue';
    if (status === 'issue' && !this.issue) {
      const happened = firstLine(ti.error?.message);
      this.issue = { did: this.lastAction || 'Started the Case', happened, expected: 'every step to complete' };
      await this.shot('issue', 'Where it stopped', [], happened).catch(() => {});
    }
    if (!this.frames.length) await this.shot(status === 'pass' ? 'check' : 'issue', 'The page at the end').catch(() => {});
    const [caseId, rest] = this.key.split('@');
    const [cid, edge] = caseId.split('~');
    const result = {
      format: FORMAT, key: this.key, case: cid, edge_case: edge || null, device: rest, driver: 'script',
      status, reason: this.cfg.reason, attempt: this.attempt, slot: this.slot,
      account: (this.cfg.accounts[this.slot] || [])[0] || null, ran_alone: this.cfg.workers === 1,
      started: this.started, finished: new Date().toISOString(), frames: this.frames,
      ...(status === 'issue' ? { issue: this.issue } : {}),
    };
    const out = path.join(this.cfg.runDir, 'results', `${this.fileKey}#${this.attempt}.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2));
    for (const ctx of this.extraContexts) await ctx.close().catch(() => {});
  }
}

export const test = base.extend({
  uat: async ({ page, browser }, use, testInfo) => {
    const u = new Uat({ page, browser, testInfo, cfg: config() });
    await use(u);
    await u.finish();
  },
});
