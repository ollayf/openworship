import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const src = resolve(import.meta.dirname, "../src");
const layers = { routes: 4, content: 4, components: 3, hooks: 3, lib: 1, adapters: 1, api: 1 };
const problems = [];

function files(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "__tests__" || f === "test" ? [] : files(p);
    return /\.(ts|tsx)$/.test(f) && !/\.(test|spec)\.tsx?$/.test(f) ? [p] : [];
  });
}

function layerOf(rel) {
  return rel.split("/")[0];
}

for (const file of files(src)) {
  const rel = relative(src, file);
  const top = layerOf(rel);
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(/(?:from\s+|import\()\s*["']([^"']+)["']/g)) {
    const spec = m[1];
    if (spec.startsWith("@supabase/") && top !== "adapters") {
      problems.push(`${rel}: only src/adapters may import ${spec}`);
    }
    let target = null;
    if (spec.startsWith("@/")) target = spec.slice(2);
    else if (spec.startsWith(".")) target = relative(src, resolve(file, "..", spec));
    if (!target || target.endsWith(".json")) continue;
    const to = layerOf(target);
    if (!(top in layers) || !(to in layers)) continue;
    if (layers[to] > layers[top]) problems.push(`${rel}: ${top}/ must not import ${to}/ (${spec})`);
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} architecture problem(s).`);
  process.exit(1);
}
console.log("Architecture rules hold.");
