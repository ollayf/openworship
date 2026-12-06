import { base, out, api, person, launch, signedInPage, btns, check, untilBody } from "./lib.mjs";
const ada = await person(`ada-${Date.now()}@example.test`, "Ada");
const song = await api("POST", `/workspaces/${ada.ws}/items`, ada.token, { kind: "song", title: "Amazing Grace", content: { slides: [
  { id: "s1", kind: "lyric", lines: ["First slide words"] }, { id: "s2", kind: "lyric", lines: ["Second slide words"] }] } });
const set = await api("POST", `/workspaces/${ada.ws}/sets`, ada.token, { title: "Sunday", entries: [{ item_id: song.id }] });
await api("POST", `/sets/${set.id}/live`, ada.token);
const browser = await launch();
const P = await signedInPage(browser, ada, { width: 390, height: 844 });
const page = P.page;
await page.goto(base + "/?tab=present", { waitUntil: "networkidle" });

await page.getByText("Remote", { exact: true }).first().click();
const live = (await api("GET", `/workspaces/${ada.ws}/sets`, ada.token))[0].live;
await untilBody(page, live.screen_code);
await page.screenshot({ path: out + "s8-remote-link.png" });
const body = (await page.locator("body").innerText()).toLowerCase();
check(body.includes(live.screen_code.toLowerCase()), "remote shows this session's screen link");
check((await page.locator("body").innerText()).includes(live.screen_url.split("/screen/")[1]), "the remote's screen link is printed in its own case, so it works typed as shown");
const S = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const screen = await S.newPage();
await screen.goto(live.screen_url, { waitUntil: "networkidle" });
await screen.getByRole("button", { name: /close/i }).click().catch(() => {});
await page.getByText("First slide words").first().waitFor({ timeout: 15000 }).catch(() => {});
await page.screenshot({ path: out + "s8-remote-controls.png" });

check(!(await page.locator("body").innerText()).toLowerCase().includes(live.screen_code.toLowerCase()), "a screen joining switches the phone to the controls");
await page.getByText("First slide words").first().click();
await untilBody(screen, "First slide words");
check((await screen.locator("body").innerText()).includes("First slide words"), "phone choosing a slide shows it on the screen");
await page.getByText("Second slide words").first().click();
await untilBody(screen, "Second slide words");
check((await screen.locator("body").innerText()).includes("Second slide words"), "next choice follows");
await screen.screenshot({ path: out + "s8-screen.png" });
console.log("ERRORS", JSON.stringify(page.errors));
await browser.close();
