import { base, out, api, person, launch, signedInPage, btns, check, untilBody } from "./lib.mjs";
import { untilText } from "./browser-skill.mjs";
const ada = await person(`ada-${Date.now()}@example.test`, "Ada");
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, { kind: "song", title: "Amazing Grace", content: { slides: [
  { id: "s1", kind: "lyric", lines: ["First slide words"] }, { id: "s2", kind: "lyric", lines: ["Second slide words"] }] } });
const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, { title: "Sunday", entries: [{ item_id: song.id }] });
const browser = await launch();
const P = await signedInPage(browser, ada, { width: 390, height: 844 });
const page = P.page;
await page.goto(base + "/", { waitUntil: "networkidle" });
check(
  (await page.getByRole("button", { name: "Go live", exact: true }).count()) === 0 &&
    (await page.getByRole("link", { name: "Edit", exact: true }).count()) === 1,
  "the phone layout's Set card has Edit and Present with words, and no Go live",
);
await page.getByRole("button", { name: "Present", exact: true }).click();
const live = await untilText(
  async () => (await api("GET", `/workspaces/${ada.ws}/sets`, ada.token))[0].live,
  (l) => !!l,
);
check(!!live, "the phone layout's Present starts the Live session");
await untilBody(page, live.projection_code);
await page.screenshot({ path: out + "s8-remote-link.png" });
const body = (await page.locator("body").innerText()).toLowerCase();
check(body.includes(live.projection_code.toLowerCase()), "remote shows this session's Projection link");
check((await page.locator("body").innerText()).includes(live.projection_url.split("/projection/")[1]), "the remote's Projection link is printed in its own case, so it works typed as shown");
const S = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const screen = await S.newPage();
await screen.goto(live.projection_url, { waitUntil: "networkidle" });
await screen.getByRole("button", { name: /close/i }).click().catch(() => {});
await page.getByText("First slide words").first().waitFor({ timeout: 15000 }).catch(() => {});
await page.screenshot({ path: out + "s8-remote-controls.png" });

check(!(await page.locator("body").innerText()).toLowerCase().includes(live.projection_code.toLowerCase()), "a screen joining switches the phone to the controls");
await page.getByText("First slide words").first().click();
await untilBody(screen, "First slide words");
check((await screen.locator("body").innerText()).includes("First slide words"), "phone choosing a slide shows it on the screen");
await page.getByText("Second slide words").first().click();
await untilBody(screen, "Second slide words");
check((await screen.locator("body").innerText()).includes("Second slide words"), "next choice follows");
await screen.screenshot({ path: out + "s8-screen.png" });

await P.ctx.setOffline(true);
await untilBody(page, "Not connected: your taps won't reach the screen");
check((await page.locator("body").innerText()).toLowerCase().includes("not connected: your taps won't reach the screen"), "offline: the phone remote says its taps won't reach the screen");
check((await page.locator('[aria-disabled="true"]').count()) > 0, "offline: the phone remote's buttons are greyed");
await page.screenshot({ path: out + "s8-remote-offline.png" });
const computer = { device: "e2e-computer-01", slot: "computer" };
await api("POST", `/sets/${set.id}/live`, ada.token, computer);
await api("PUT", `/live/${live.id}/state`, ada.token, { seq: 99, device: computer.device, state: { setId: song.id, slideId: "s1" } });
await P.ctx.setOffline(false);
await untilBody(screen, "First slide words");
await page.waitForFunction(() => !document.querySelector('[aria-disabled="true"]'), null, { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(2000);
const firstThumb = await page.locator('[aria-label="Amazing Grace, slide 1"]').getAttribute("class");
check(firstThumb.includes("--live-color"), "back online: the phone remote jumps to the current slide");
console.log("ERRORS", JSON.stringify(page.errors));
await browser.close();
