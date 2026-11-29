const [email, name = ""] = process.argv.slice(2);
if (!email) {
  console.error("usage: OW_E2E_BASE=https://openworship.vercel.app node login-link.mjs <email> [name]");
  process.exit(2);
}
process.env.OW_E2E_BASE ??= "https://openworship.vercel.app";
const { ensureAccount, loginLink, supabaseMode, base } = await import("../../../../e2e/lib.mjs");
if (!supabaseMode) {
  console.error(`${base} is not running on Supabase. Local runs sign in with the test people on the login page.`);
  process.exit(2);
}
if (!email.endsWith("@example.test")) {
  console.error("Online walkthroughs use throwaway @example.test accounts only.");
  process.exit(2);
}
await ensureAccount(email, name);
console.log(await loginLink(email));
