process.env.OW_E2E_BASE ??= "https://openworship.vercel.app";
const { removeTestAccounts, supabaseMode, base } = await import("../../../../e2e/lib.mjs");
if (!supabaseMode) {
  console.log(`${base} is local; nothing to clean up online.`);
  process.exit(0);
}
const { removed, failed } = await removeTestAccounts();
console.log(`Removed ${removed} throwaway accounts and their data${failed.length ? `; could not remove ${failed.join(", ")}` : ""}.`);
process.exit(failed.length ? 1 : 0);
