import { test, expect } from "./uat-fixture.mjs";
import { signIn, newPerson } from "./sign-in.mjs";

const stamp = () => Date.now().toString(36);
const lyricsBox = (page) => page.getByRole("textbox", { name: /^Paste lyrics here/ });

async function groupsOf(page) {
  const pill = page.getByTitle("Switch group");
  const firstTime = page.getByRole("button", { name: "New Item" });
  await expect(pill.or(firstTime).first()).toBeVisible({ timeout: 20000 });
  if (!(await pill.isVisible())) return [];
  await pill.click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "+ New group" })).toBeVisible();
  const names = (await menu.getByRole("menuitem").allInnerTexts()).map((n) => n.trim());
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  return names.filter((n) => !/^(personal|\+ new group)$/i.test(n));
}

async function switchTo(page, name) {
  const pill = page.getByTitle("Switch group");
  await pill.click();
  await page.getByRole("menuitem", { name, exact: true }).click();
  await expect(pill).toHaveText(name);
}

async function manage(page) {
  await page.getByRole("banner").getByRole("button", { name: "Manage", exact: true }).click();
  const d = page.getByRole("dialog", { name: "Manage group" });
  await expect(d.getByText("Members")).toBeVisible();
  return d;
}

async function inviteLink(page, d) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await d.getByRole("button", { name: "Create invite link" }).click();
  await expect(d.getByRole("status")).toContainText("Link copied");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/join\//);
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await d.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(d).toHaveCount(0);
  return link;
}

async function join(other, link, group) {
  await other.goto(link);
  await other.getByRole("button", { name: "Join", exact: true }).click();
  await expect(other.getByTitle("Switch group")).toHaveText(group);
}

async function createGroup(page, name) {
  await page.getByTitle("Switch group").click();
  await page.getByRole("menuitem", { name: "+ New group" }).click();
  const d = page.getByRole("dialog", { name: "New group" });
  await d.getByRole("textbox", { name: "Group name" }).fill(name);
  await d.getByRole("button", { name: "Create", exact: true }).click();
  await page
    .getByRole("alertdialog", { name: "Share your catalogue?" })
    .getByRole("button", { name: "Not now" })
    .click();
  await expect(page.getByTitle("Switch group")).toHaveText(name);
  const invite = page.getByRole("dialog", { name: "Invite people" });
  await expect(invite).toBeVisible();
  return invite;
}

async function deleteGroup(page, uat, name) {
  await uat.open("/");
  await switchTo(page, name);
  const d = await manage(page);
  await d.getByRole("button", { name: "Delete group" }).click();
  await d.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByTitle("Switch group")).toHaveText("Personal");
}

const saved = (page, text) =>
  page.waitForResponse(
    (r) =>
      r.request().method() === "PUT" &&
      /\/api\/items\/[^/?]+$/.test(new URL(r.url()).pathname) &&
      (r.request().postData() ?? "").includes(text),
  );

async function addLine(page, line) {
  const box = lyricsBox(page);
  await box.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(`\n${line}`);
}

test("two-editors", async ({ page, uat }) => {
  test.setTimeout(180000);
  const id = stamp();
  const song = `Two Editors ${id}`;
  const first = `Two editors one song ${id}`;
  const oneLine = `Person one saved ${id}`;
  const twoLine = `Person two saved ${id}`;
  let made = "";
  let group = "";
  let other = null;
  try {
    await signIn(uat);
    await uat.open("/");
    await uat.act(
      "Person 1 makes a Group (when they have none), invites person 2, and adds a song to it; both people open that song, and person 1 saves a change",
      page.getByTitle("Switch group"),
      async () => {
        const mine = await groupsOf(page);
        other = await newPerson(uat, 1);
        await uat.open("/", other);
        const theirs = await groupsOf(other);
        group = mine.find((g) => theirs.includes(g)) ?? "";
        if (!group && mine.length < 3) {
          group = `UAT Editors ${id}`;
          const invite = await createGroup(page, group);
          made = group;
          await join(other, await inviteLink(page, invite), group);
        } else if (!group) {
          group = mine[0];
          await switchTo(page, group);
          await join(other, await inviteLink(page, await manage(page)), group);
        }
        await switchTo(page, group);
        await page.getByRole("button", { name: "New", exact: true }).last().click();
        await page.getByRole("menuitem", { name: "New Song" }).click();
        await page.waitForURL(/\/set\//);
        await page.getByRole("heading", { level: 1 }).click();
        const name = page.getByRole("banner").getByRole("textbox").first();
        await name.fill(song);
        await name.press("Enter");
        await expect(page.getByRole("heading", { level: 1, name: song })).toBeVisible();
        const filled = saved(page, first);
        await lyricsBox(page).fill(`[Verse 1]\n${first}`);
        expect((await filled).ok()).toBe(true);

        if ((await other.getByTitle("Switch group").innerText()).trim() !== group) {
          await switchTo(other, group);
        }
        const row = other
          .getByRole("main")
          .getByRole("listitem")
          .filter({ hasText: song, has: other.getByRole("link", { name: "Edit item" }) });
        await expect(async () => {
          await other.reload();
          await expect(row).toBeVisible({ timeout: 3000 });
        }).toPass({ timeout: 30000 });
        await row.getByRole("link", { name: "Edit item" }).click();
        await other.waitForURL(/\/set\//);
        await expect(other.getByRole("heading", { level: 1, name: song })).toBeVisible();
        await expect(lyricsBox(other)).toHaveValue(new RegExp(first));
        await other.route(
          (url) => /^\/api\/(workspaces\/[^/]+\/items|items\/)/.test(url.pathname),
          (route) => (route.request().method() === "GET" ? route.abort() : route.fallback()),
        );

        const done = saved(page, oneLine);
        await addLine(page, oneLine);
        expect((await done).ok()).toBe(true);
      },
    );
    await uat.check("→ Person 1's change is saved", lyricsBox(page), async (el) => {
      await page.reload();
      await expect(el).toHaveValue(new RegExp(oneLine));
    });

    await uat.act(
      "Person 2, still on the old version, saves a different change",
      lyricsBox(other),
      async () => {
        await expect(lyricsBox(other)).not.toHaveValue(new RegExp(oneLine));
        const refused = saved(other, twoLine);
        await addLine(other, twoLine);
        expect((await refused).status()).toBe(409);
      },
    );
    await uat.check(
      "→ Person 2 is told someone else saved first, and the editor refreshes",
      other.getByText(/Someone else saved this item since you opened it/),
      async (el) => {
        await expect(el).toBeVisible();
        await expect(lyricsBox(other)).toHaveValue(new RegExp(oneLine));
        await expect(lyricsBox(other)).not.toHaveValue(new RegExp(twoLine));
      },
    );
  } finally {
    if (other) await other.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {});
    if (made) await deleteGroup(page, uat, made).catch(() => {});
  }
});
