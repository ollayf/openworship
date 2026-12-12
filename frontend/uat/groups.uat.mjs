import { test, expect } from "./uat-fixture.mjs";
import { signIn, newPerson } from "./sign-in.mjs";

const stamp = () => Date.now().toString(36);
const photo = new URL("../../e2e/photo.png", import.meta.url).pathname;

async function groupsOf(page) {
  const pill = page.getByTitle("Switch group");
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

async function closeDialog(page, name) {
  const d = page.getByRole("dialog", { name });
  await d.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(d).toHaveCount(0);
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
  await expect(page.getByRole("dialog", { name: "Invite people" })).toBeVisible();
}

async function inviteLink(page, d) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await d.getByRole("button", { name: "Create invite link" }).click();
  await expect(d.getByRole("status")).toContainText("Link copied");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/join\//);
  return page.evaluate(() => navigator.clipboard.readText());
}

async function deleteGroup(page, uat, name) {
  await uat.open("/");
  await switchTo(page, name);
  const d = await manage(page);
  await d.getByRole("button", { name: "Delete group" }).click();
  await d.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByTitle("Switch group")).toHaveText("Personal");
}

async function makePicture(page, uat, title) {
  await uat.open("/");
  await page.getByRole("button", { name: "New", exact: true }).last().click();
  await page.getByRole("menuitem", { name: "New Media" }).click();
  await page.waitForURL(/\/set\//);
  await page.getByRole("heading", { level: 1 }).click();
  const name = page.getByRole("banner").getByRole("textbox").first();
  await name.fill(title);
  await name.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await page.locator('input[type="file"]').first().setInputFiles(photo);
  await expect(page.locator('[style*="?e="]').first()).toBeAttached({ timeout: 20000 });
  await page.waitForLoadState("networkidle");
}

const pictureLoads = (el) =>
  el.evaluate(
    (node) =>
      new Promise((resolve) => {
        const src = getComputedStyle(node).backgroundImage.replace(/^url\("?|"?\)$/g, "");
        const img = new Image();
        img.onload = () => resolve(img.naturalWidth > 0);
        img.onerror = () => resolve(false);
        img.src = src;
      }),
  );

test("groups", async ({ page, uat }) => {
  test.setTimeout(180000);
  const id = stamp();
  const group = `UAT Group ${id}`;
  const picture = `UAT Group Picture ${id}`;
  let made = false;
  let link = "";
  let other = null;
  const personRow = () =>
    page
      .getByRole("dialog", { name: "Manage group" })
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: "Hand over" }) });
  try {
    await signIn(uat);
    await uat.open("/");
    await uat.act(
      "As person 1, create a Group and copy its invite link (when person 1 is already in 3 Groups, the most allowed, first delete a Group of theirs that an earlier test made)",
      page.getByTitle("Switch group"),
      async () => {
        const mine = await groupsOf(page);
        if (mine.length >= 3) {
          const old = mine.find((n) => /^UAT Group /.test(n));
          expect(old, `person 1 is in ${mine.join(", ")}, none made by a test`).toBeTruthy();
          await deleteGroup(page, uat, old);
        }
        await createGroup(page, group);
        made = true;
        link = await inviteLink(page, page.getByRole("dialog", { name: "Invite people" }));
      },
    );
    await uat.check(
      "→ The invite link shows",
      page.getByRole("dialog", { name: "Invite people" }).getByRole("listitem").filter({
        hasText: "Member link",
      }),
      async (el) => {
        await expect(el).toBeVisible();
        await expect(el.getByRole("button", { name: "Copy link" })).toBeVisible();
        expect(new URL(link).pathname).toMatch(/^\/join\/[A-Za-z0-9_-]{6,}$/);
      },
    );

    await uat.act(
      "As person 2, open the invite link and join",
      page.getByRole("dialog", { name: "Invite people" }),
      async () => {
        other = await newPerson(uat, 1);
        await other.goto(link);
        await expect(other.getByRole("heading", { level: 1, name: `Join ${group}` })).toBeVisible();
        await other.getByRole("button", { name: "Join", exact: true }).click();
        await expect(other.getByTitle("Switch group")).toHaveText(group);
        await closeDialog(page, "Invite people");
        await manage(page);
      },
    );
    await uat.check("→ Person 2 is a Member of the Group", personRow(), async (el) => {
      await expect(other.getByTitle("Switch group")).toHaveText(group);
      await expect(personRow()).toHaveCount(1);
      await expect(el.getByText("Member", { exact: true })).toBeVisible();
      await expect(el.getByRole("button", { name: "Make admin" })).toBeVisible();
    });

    await uat.act(
      "As person 1, change person 2's role",
      personRow().getByRole("button", { name: "Make admin" }),
    );
    await uat.check("→ The new role shows for person 2", personRow(), async (el) => {
      await expect(el.getByText("Admin", { exact: true })).toBeVisible();
      await expect(el.getByRole("button", { name: "Make member" })).toBeVisible();
    });

    await uat.act(
      "As person 1, copy an item with a picture into the Group",
      page.getByRole("dialog", { name: "Manage group" }),
      async () => {
        await closeDialog(page, "Manage group");
        await switchTo(page, "Personal");
        await makePicture(page, uat, picture);
        await uat.open("/");
        const row = page
          .getByRole("main")
          .getByRole("listitem")
          .filter({ hasText: picture, has: page.getByRole("button", { name: "Share item" }) });
        await row.getByRole("button", { name: "Share item" }).click();
        const share = page.getByRole("dialog", { name: "Share this item" });
        const copied = page.waitForResponse(
          (r) => r.request().method() === "POST" && r.url().includes("/api/"),
        );
        await share.getByRole("button", { name: `Copy to ${group}`, exact: true }).click();
        expect((await copied).ok()).toBe(true);
      },
    );
    const shown = other.locator('[style*="/api/media/files/"]');
    await uat.check(
      "→ Person 2 sees the item in the Group's catalogue, and its picture loads",
      shown,
      async () => {
        await other.reload();
        await expect(other.getByTitle("Switch group")).toHaveText(group);
        const row = other
          .getByRole("main")
          .getByRole("listitem")
          .filter({ hasText: picture, has: other.getByRole("link", { name: "Edit item" }) });
        await expect(row).toBeVisible({ timeout: 15000 });
        await row.getByRole("link", { name: "Edit item" }).click();
        await other.waitForURL(/\/set\//);
        await expect(other.getByRole("heading", { level: 1, name: picture })).toBeVisible();
        await expect(shown.first()).toBeVisible({ timeout: 15000 });
        expect(await pictureLoads(shown.first())).toBe(true);
      },
    );
  } finally {
    if (made) await deleteGroup(page, uat, group).catch(() => {});
  }
});
