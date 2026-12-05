import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { canonicalVersion, parseReference, splitReferences, versionForAbbr } from "@/lib/bible";
import { importBlocks, joinBlocks, legacyImportBlock, versionNames } from "@/lib/scripture-import";
import { parseScriptureFromText, versionTextToSlides } from "@/lib/slide-text";
import type { Slide } from "@/lib/types";

const DIR = resolve(__dirname, "../../../../backend/tests/fixtures/scripture");
const inputs = JSON.parse(readFileSync(`${DIR}/inputs.json`, "utf8")) as {
  bolls: Record<string, unknown>;
  youversion: Record<string, unknown>;
};

type Case = {
  name: string;
  kind: "scripture" | "message";
  references: string[];
  versions: string[];
  verses_per_slide?: number;
  keep_line_breaks?: boolean;
};

vi.mock("@/adapters/signin", () => ({
  getSignIn: async () => ({ token: async () => null }),
}));

function serve(url: string): Response {
  const [route, query = ""] = url.split("?");
  const bolls = route.match(/^\/api\/scripture\/bolls\/(.+)$/);
  const yv = route.match(/^\/api\/scripture\/youversion\/(.+)$/);
  const found = bolls
    ? inputs.bolls[decodeURIComponent(bolls[1])]
    : yv && query === "format=html"
      ? inputs.youversion[decodeURIComponent(yv[1])]
      : undefined;
  if (found === undefined) return new Response(JSON.stringify({ detail: url }), { status: 404 });
  return new Response(JSON.stringify(found), { status: 200 });
}

function key(v: string): string {
  return canonicalVersion(versionForAbbr(v) ?? v);
}

function withoutIds(slides: Slide[]) {
  return slides.map(({ id: _id, ...rest }) =>
    Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)),
  );
}

async function scriptureDocument(c: Case) {
  const [v1, v2 = ""] = c.versions.map(key);
  const versesPer = c.verses_per_slide ?? 1;
  const opts = { keepLineBreaks: !!c.keep_line_breaks, versionRefs: true };
  if (!v2) {
    let text = "";
    let title = "";
    for (const q of c.references) {
      const { block, labelled } = await legacyImportBlock(q, v1, versesPer, opts);
      if (!text.trim()) title = labelled;
      text = text.trim() ? `${text}\n\n---\n\n${block}` : block;
    }
    return { title, content: { slides: withoutIds(parseScriptureFromText(text, versesPer, {})) } };
  }
  const vPer = Math.min(versesPer, 2);
  let box1 = "";
  let box2 = "";
  let title = "";
  const imports: string[] = [];
  for (const q of c.references) {
    const b = await importBlocks(q, v1, v2, vPer, opts);
    const hadText = box1.trim() !== "" || box2.trim() !== "";
    box1 = joinBlocks(box1, b.box1);
    box2 = joinBlocks(box2, b.box2);
    imports.push(q);
    if (!hadText) title = `${b.ref1} ${versionNames(v1, v2)}`;
  }
  const slides = versionTextToSlides({ [v1]: box1, [v2]: box2 }, [v1, v2], {});
  return {
    title,
    content: { slides: withoutIds(slides), versions: [v1, v2], scriptureImports: imports },
  };
}

async function messageSlides(c: Case) {
  const versions = c.versions.map(key);
  const [v1, v2 = ""] = versions;
  const vPer = v2 ? Math.min(c.verses_per_slide ?? 1, 2) : (c.verses_per_slide ?? 1);
  const opts = { keepLineBreaks: !!c.keep_line_breaks, versionRefs: true };
  let existing: Slide[] = [{ id: "p1", kind: "point", pointType: "statement", lines: ["Welcome"] }];
  for (const q of c.references) {
    const b = await importBlocks(q, v1, v2, vPer, opts);
    const built = v2
      ? versionTextToSlides({ [v1]: b.box1, [v2]: b.box2 }, versions, {})
      : parseScriptureFromText(b.box1, vPer, {});
    const nextIdx = existing.reduce((m, s) => Math.max(m, s.importIndex ?? 0), -1) + 1;
    existing = [...existing, ...built.map((s) => ({ ...s, importIndex: nextIdx }))];
  }
  return { slides: withoutIds(existing) };
}

describe("the scripture documents the backend must match", () => {
  it("are what the app's own builder makes from the shared fixtures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => serve(url)),
    );
    const cases = JSON.parse(readFileSync(`${DIR}/cases.json`, "utf8")) as Case[];
    const built: Record<string, unknown> = {};
    for (const c of cases) {
      built[c.name] = c.kind === "message" ? await messageSlides(c) : await scriptureDocument(c);
    }
    const file = `${DIR}/expected.json`;
    if (process.env.UPDATE_SCRIPTURE_FIXTURES) {
      writeFileSync(file, JSON.stringify(built, null, 1) + "\n");
    }
    expect(built).toEqual(JSON.parse(readFileSync(file, "utf8")));
  });
});

describe("the references the backend must read the same way", () => {
  it("splits and reads each reference as the backend does", () => {
    const cases = JSON.parse(readFileSync(`${DIR}/references.json`, "utf8")) as {
      split: Record<string, string[]>;
      parse: Record<string, (number | boolean)[] | null>;
    };
    for (const [given, expected] of Object.entries(cases.split)) {
      expect(splitReferences(given), given).toEqual(expected);
    }
    for (const [given, expected] of Object.entries(cases.parse)) {
      const found = parseReference(given);
      const shown = found && [
        found.bookId,
        found.startChapter,
        found.startVerse,
        found.endChapter,
        found.endVerse,
        found.wholeChapter,
      ];
      expect(shown, given).toEqual(expected);
    }
  });
});
