import { base, out, api, person, launch, signedInPage, btns, check, untilBody } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";
const ada = await person(`ada-${Date.now()}@example.test`, "Ada");
const browser = await launch();
const { page } = await signedInPage(browser, ada);
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.getByRole("button", { name: /new item/i }).first().click();
await page.locator("[role=menuitem]", { hasText: /scripture/i }).first().click();

const ref = page.getByPlaceholder(/john 3/i).first();
await ref.fill("John 3:16");
await page.getByRole("button", { name: /^import$/i }).click();
await untilBody(page, "youversion isn't set up");
const body1 = (await page.locator("body").innerText()).toLowerCase();
check(body1.includes("youversion isn't set up"), "NIV without a server key explains why");
await page.locator("div.pill[tabindex=\"0\"]", { hasText: "NIV" }).first().click();
await page.waitForTimeout(500);
await page.screenshot({ path: out + "s6-version-picker.png" });
const search = page.locator("input:visible").last();
await search.fill("KJV");
await page.getByText(/^KJV/).first().click().catch(async () => {  });
await page.waitForTimeout(500);
await ref.fill("John 3:16");
await page.getByRole("button", { name: /^import$/i }).click();
let items = await untilText(
  () => api("GET", `/workspaces/${ada.ws}/items`, ada.token),
  (list) => JSON.stringify(list.find((i) => i.kind === "scripture")?.content ?? {}).toLowerCase().includes("loved the world"),
);
await page.screenshot({ path: out + "s6-scripture.png" });
const scr = items.find((i) => i.kind === "scripture");
check(JSON.stringify(scr?.content ?? {}).toLowerCase().includes("loved the world"), "scripture fetched through the backend and saved: " + JSON.stringify(scr?.content?.slides?.[0]?.lines ?? scr?.title));

await page.getByRole("button", { name: /add a point/i }).first().click();
await page.getByRole("menuitem", { name: /statement/i }).first().click();
await page.getByRole("menu").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
const pointBox = page.locator("[data-editor-scroll] textarea:visible, [data-editor-scroll] [contenteditable=true]:visible").last();
await pointBox.waitFor({ timeout: 15000 }).catch(() => {});
await pointBox.click();
await page.keyboard.type("Grace is a gift");
const asMessage = await untilText(
  () => api("GET", `/items/${scr?.id}`, ada.token),
  (x) => x.kind === "message" && JSON.stringify(x.content).includes("Grace is a gift"),
);
check(
  asMessage.kind === "message" && JSON.stringify(asMessage.content).includes("Grace is a gift"),
  "a point added on the screen saves the scripture item as a message: " + asMessage.kind,
);
await page.reload({ waitUntil: "networkidle" });
await untilBody(page, "grace is a gift");
await page.screenshot({ path: out + "s6-message-after-reload.png" });
const badge = page.locator("header").getByText("message", { exact: true });
check(
  (await badge.count()) > 0 && (await page.locator("body").innerText()).includes("Grace is a gift"),
  "after a reload it is still a message with its point",
);

await page.goto(base + "/", { waitUntil: "networkidle" });
await page.getByRole("button", { name: /^new$/i }).last().click();
await page.locator("[role=menuitem]", { hasText: /media/i }).first().click();
await page.waitForTimeout(1500);

const fileInput = page.locator("input[type=file]").first();
await fileInput.setInputFiles(new URL("./photo.png", import.meta.url).pathname);
items = await untilText(
  () => api("GET", `/workspaces/${ada.ws}/items`, ada.token),
  (list) => (list.find((i) => i.kind === "media")?.content?.slides?.[0]?.imageUrl ?? "").startsWith("/api/media/files/"),
);
await page.screenshot({ path: out + "s6-media.png" });
const media = items.find((i) => i.kind === "media");
const url = media?.content?.slides?.[0]?.imageUrl ?? "";
check(url.startsWith("/api/media/files/"), "image uploaded to storage, slide keeps only the URL: " + url.slice(0, 60));
const served = await fetch(new URL(url, base));
check(served.ok && (served.headers.get("content-type") ?? "").startsWith("image/"), "uploaded image is served");
const usage = await api("GET", `/workspaces/${ada.ws}/media/usage`, ada.token);
check(usage.used > 0, "workspace storage use counted: " + usage.used);
console.log("ERRORS", JSON.stringify(page.errors));
await browser.close();
