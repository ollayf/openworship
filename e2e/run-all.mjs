import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { base, removeTestAccounts, supabaseMode, target } from "./lib.mjs";
import { scriptsFor } from "./target.mjs";

const here = new URL(".", import.meta.url).pathname;
mkdirSync(here + ".shots", { recursive: true });
const only = process.argv.slice(2);
console.log(`Target: ${target.name}, ${base}${target.writes ? "" : " (read-only)"}`);
let failed = false;
try {
  for (const f of scriptsFor(target, readdirSync(here).sort())) {
    if (only.length && !only.some((o) => f.startsWith(o))) continue;
    console.log(`\n# ${f}`);
    try {
      process.stdout.write(execFileSync("node", [here + f], { encoding: "utf8", env: process.env }));
    } catch (e) {
      process.stdout.write(e.stdout ?? "");
      process.stdout.write(e.stderr ?? "");
      failed = true;
    }
  }
} finally {
  if (supabaseMode && target.writes) {
    const { removed, viewers, failed: left } = await removeTestAccounts();
    if (left.length) failed = true;
    console.log(`\nRemoved ${removed} test accounts and ${viewers} anonymous sign-ins${left.length ? `; could not remove ${left.join(", ")}` : ""}`);
  }
}
process.exit(failed ? 1 : 0);
