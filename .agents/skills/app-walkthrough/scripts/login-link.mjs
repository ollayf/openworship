const [email, name = ""] = process.argv.slice(2);
if (!email) {
  console.error("usage: node login-link.mjs <email> [name]   (OW_E2E_TARGET defaults to dev)");
  process.exit(2);
}
process.env.OW_E2E_TARGET ??= "dev";
if (process.env.OW_E2E_TARGET !== "dev") {
  console.error(`Login links are for the dev target only. Local runs sign in with the test people on the login page; prod is checked without signing in.`);
  process.exit(2);
}
if (!email.endsWith("@example.test")) {
  console.error("Dev walkthroughs use throwaway @example.test accounts only.");
  process.exit(2);
}
const { ensureAccount, loginLink, noteViewersBefore } = await import("../../../../e2e/lib.mjs");
noteViewersBefore();
await ensureAccount(email, name);
console.log(await loginLink(email));
