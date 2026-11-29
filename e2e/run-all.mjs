import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { base, removeTestAccounts, supabaseMode } from "./lib.mjs";

const here = new URL(".", import.meta.url).pathname;
mkdirSync(here + ".shots", { recursive: true });
const skip = new Set(["lib.mjs", "run-all.mjs", "browser-skill.mjs", ...(supabaseMode ? [] : ["hosted.mjs"])]);
const only = process.argv.slice(2);
console.log(`Target: ${base} (${supabaseMode ? "Supabase" : "local"})`);
let failed = false;
try {
  for (const f of readdirSync(here).filter((f) => f.endsWith(".mjs") && !skip.has(f))) {
    if (only.length && !only.some((o) => f.startsWith(o))) continue;
    console.log(`\n# ${f}`);
    try {
      process.stdout.write(
        execFileSync("node", [here + f], { encoding: "utf8", env: { ...process.env, OW_E2E_BASE: base } }),
      );
    } catch (e) {
      process.stdout.write(e.stdout ?? "");
      process.stdout.write(e.stderr ?? "");
      failed = true;
    }
  }
} finally {
  if (supabaseMode) {
    const { removed, failed: left } = await removeTestAccounts();
    console.log(`\nRemoved ${removed} test accounts${left.length ? `; could not remove ${left.join(", ")}` : ""}`);
  }
}
process.exit(failed ? 1 : 0);
