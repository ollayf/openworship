import { alignVerses, fetchScripture, splitRefLabel, versionAbbr, withVersionCode } from "./bible";
import { verseRange, verseTag } from "./verse-ref";

export type ImportOptions = { keepLineBreaks: boolean; versionRefs: boolean; from?: string };

export type ImportBlocks = { box1: string; box2: string; unmatched: number; ref1: string };

export async function importBlocks(
  q: string,
  v1: string,
  v2: string,
  vPer: number,
  { keepLineBreaks, versionRefs, from }: ImportOptions,
): Promise<ImportBlocks> {
  const extra = from ? [from] : [];
  if (v2) {
    const [first, second] = await Promise.all([
      fetchScripture(q, v1, { removeLineBreaks: !keepLineBreaks, hints: [v2, ...extra] }),
      fetchScripture(q, v2, { removeLineBreaks: !keepLineBreaks, hints: [v1, ...extra] }),
    ]);
    const { rows, unmatched } = alignVerses(
      { code: v1, verses: first.verses },
      { code: v2, verses: second.verses },
    );
    const b1: string[] = [];
    const b2: string[] = [];
    for (let i = 0; i < rows.length; i += vPer) {
      const chunk = rows.slice(i, i + vPer);
      const t1 = chunk
        .map((r) => r.byVersion[v1] ?? "")
        .filter(Boolean)
        .join(" ");
      const t2 = chunk
        .map((r) => r.byVersion[v2] ?? "")
        .filter(Boolean)
        .join(" ");
      const tag = verseTag(verseRange(chunk) ?? "");
      const h1 = i === 0 ? `[${withVersionCode(first.reference, v1, versionRefs)}]\n` : "";
      const h2 = i === 0 ? `[${withVersionCode(second.reference, v2, versionRefs)}]\n` : "";
      b1.push(`${h1}${tag}\n${t1}`);
      b2.push(`${h2}${tag}\n${t2}`);
    }
    return {
      box1: b1.join("\n---\n"),
      box2: b2.join("\n---\n"),
      unmatched,
      ref1: first.reference,
    };
  }
  const { reference, verses } = await fetchScripture(q, v1, {
    removeLineBreaks: !keepLineBreaks,
    hints: extra,
  });
  const b1: string[] = [];
  for (let i = 0; i < verses.length; i += vPer) {
    const chunk = verses.slice(i, i + vPer);
    const group = chunk.map((x) => x.text.trim()).join(" ");
    const head = i === 0 ? `[${withVersionCode(reference, v1, versionRefs)}]\n` : "";
    b1.push(`${head}${verseTag(verseRange(chunk) ?? "")}\n${group}`);
  }
  return { box1: b1.join("\n---\n"), box2: "", unmatched: 0, ref1: reference };
}

export async function legacyImportBlock(
  q: string,
  v1: string,
  versesPer: number,
  { keepLineBreaks, versionRefs }: Omit<ImportOptions, "from">,
): Promise<{ block: string; labelled: string }> {
  const { reference, verses } = await fetchScripture(q, v1, {
    removeLineBreaks: !keepLineBreaks,
  });
  const labelled = withVersionCode(reference, v1, versionRefs);
  const parts: string[] = [];
  for (let i = 0; i < verses.length; i += versesPer) {
    if (i > 0) parts.push("---");
    const group = verses.slice(i, i + versesPer);
    const verseTexts = group.map((v) => v.text.trim()).join(" ");
    const tag = verseTag(verseRange(group) ?? "");
    parts.push(i === 0 ? `[${labelled}]\n${tag}\n${verseTexts}` : `${tag}\n${verseTexts}`);
  }
  return { block: parts.join("\n\n"), labelled };
}

export function joinBlocks(prev: string, add: string): string {
  return prev.trim() && add ? `${prev}\n---\n${add}` : prev.trim() || add;
}

export function versionNames(v1: string, v2: string): string {
  return `${versionAbbr(v1)}${v2 ? ` / ${versionAbbr(v2)}` : ""}`;
}

const TITLE_REF = /^(.*\S)\s+(\p{Nd}+)[:：](\S+)$/u;

export function passagesTitle(labels: string[], names: string): string {
  const parts: string[] = [];
  let last: [string, string] | null = null;
  for (const label of labels) {
    const bare = splitRefLabel(label).ref;
    const m = TITLE_REF.exec(bare);
    const here: [string, string] | null = m ? [m[1], m[2]] : null;
    if (m && here && last && parts.length && here[0] === last[0]) {
      parts[parts.length - 1] += here[1] === last[1] ? `, ${m[3]}` : `; ${m[2]}:${m[3]}`;
    } else parts.push(bare);
    last = here;
  }
  const joined = parts.join("; ");
  return names && joined ? `${joined} ${names}` : joined;
}
