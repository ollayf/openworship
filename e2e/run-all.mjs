import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";

const here = new URL(".", import.meta.url).pathname;
mkdirSync(here + ".shots", { recursive: true });
let failed = false;
for (const f of readdirSync(here).filter((f) => f.endsWith(".mjs") && !["lib.mjs", "run-all.mjs", "browser-skill.mjs"].includes(f))) {
  console.log(`\n# ${f}`);
  try {
    process.stdout.write(execFileSync("node", [here + f], { encoding: "utf8" }));
  } catch (e) {
    process.stdout.write(e.stdout ?? "");
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
