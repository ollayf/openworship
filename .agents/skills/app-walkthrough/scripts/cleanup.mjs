process.env.OW_E2E_TARGET ??= "dev";
const { removeTestAccounts, target } = await import("../../../../e2e/lib.mjs");
if (target.name !== "dev") {
  console.log(`The ${target.name} target creates no throwaway accounts; nothing to clean up.`);
  process.exit(0);
}
const { removed, failed } = await removeTestAccounts();
console.log(`Removed ${removed} throwaway accounts and their data${failed.length ? `; could not remove ${failed.join(", ")}` : ""}.`);
process.exit(failed.length ? 1 : 0);
