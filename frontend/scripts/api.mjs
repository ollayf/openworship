import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const here = resolve(import.meta.dirname, "..");
const backend = resolve(here, "../backend");
const check = process.argv.includes("--check");

const spec = execFileSync("uv", ["run", "python", "scripts/openapi.py"], {
  cwd: backend,
  env: { ...process.env, PYTHONPATH: backend },
  encoding: "utf8",
});
const dir = check ? mkdtempSync(join(tmpdir(), "ow-api-")) : join(here, "src/api");
writeFileSync(join(dir, "openapi.json"), spec);
execFileSync(
  join(here, "node_modules/.bin/openapi-typescript"),
  [join(dir, "openapi.json"), "-o", join(dir, "schema.d.ts")],
  { stdio: "ignore" },
);
if (check) {
  for (const f of ["openapi.json", "schema.d.ts"]) {
    if (readFileSync(join(dir, f), "utf8") !== readFileSync(join(here, "src/api", f), "utf8")) {
      console.error(`src/api/${f} is out of date. Run npm run api:generate.`);
      process.exit(1);
    }
  }
  console.log("API types are current.");
}
