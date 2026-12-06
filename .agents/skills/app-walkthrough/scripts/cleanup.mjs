process.env.OW_E2E_TARGET ??= "dev";
const { recordViewersSince, removeTestAccounts, target } = await import("../../../../e2e/lib.mjs");
if (target.name !== "dev") {
  console.log(`The ${target.name} target creates no throwaway accounts; nothing to clean up.`);
  process.exit(0);
}
const added = recordViewersSince();
if (added === null) console.log("No walkthrough sign-in was noted, so the browser profile was not read for anonymous sign-ins.");
else console.log(`Found ${added} new anonymous sign-ins in the browser profile.`);
const { removed, viewers, failed } = await removeTestAccounts();
console.log(`Removed ${removed} throwaway accounts and their data, and ${viewers} anonymous sign-ins${failed.length ? `; could not remove ${failed.join(", ")}` : ""}.`);
process.exit(failed.length ? 1 : 0);
