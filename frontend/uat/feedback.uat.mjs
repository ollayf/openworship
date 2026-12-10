import { test, expect } from "./uat-fixture.mjs";
import { signIn } from "./sign-in.mjs";

test("feedback", async ({ page, uat }) => {
  const message = `UAT feedback ${Date.now().toString(36)}: thank you for this app.`;

  await signIn(uat);
  await uat.open("/");
  await uat.act(
    "Open Feedback and send a short message",
    page.getByRole("contentinfo").getByRole("link", { name: "Feedback" }),
    async (el) => {
      await el.click();
      await page.waitForURL(/\/feedback/);
      await page.getByRole("button", { name: "Encouragement" }).click();
      await page.getByRole("main").getByRole("textbox").fill(message);
      await page.getByRole("button", { name: "Send Feedback" }).click();
    },
  );
  await uat.check(
    "→ A confirmation shows",
    page.getByText(/Thanks for sending in your feedback!/i),
  );
});
