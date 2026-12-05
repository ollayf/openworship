import random
import re
import string
from dataclasses import dataclass, field
from typing import Any

from app.features.scripture import versions
from app.features.scripture.passages import Fetcher, Verse, fetch_passage
from app.features.scripture.text import WS_CHARS, S, trim

SEGMENT_SPLIT = re.compile(rf"^---{S}*$", re.MULTILINE)
HEADER = re.compile(rf"^{S}*\[(.+)\]{S}*\Z")
VERSE_TAG = re.compile(rf"^{S}*\{{([0-9]+:[0-9]+(?:-(?:[0-9]+:)?[0-9]+)?)\}}{S}*\Z")
RANGE = re.compile(r"^([0-9]+):([0-9]+)(?:-(?:([0-9]+):)?([0-9]+))?\Z")
ALPHABET = string.digits + string.ascii_lowercase


def uid() -> str:
    return "".join(random.choice(ALPHABET) for _ in range(8))


def format_range(sc: int, sv: int, ec: int, ev: int) -> str:
    if sc == ec:
        return f"{sc}:{sv}" if sv == ev else f"{sc}:{sv}-{ev}"
    return f"{sc}:{sv}-{ec}:{ev}"


def verse_range(verses: list[Verse]) -> str | None:
    if not verses:
        return None
    a, b = verses[0], verses[-1]
    return format_range(a.chapter, a.verse, b.chapter, b.verse)


def parse_range(value: str) -> tuple[int, int, int, int] | None:
    m = RANGE.match(trim(value))
    if not m:
        return None
    sc, sv = int(m.group(1)), int(m.group(2))
    ec = int(m.group(3)) if m.group(3) else sc
    ev = int(m.group(4)) if m.group(4) else sv
    return sc, sv, ec, ev


def span_ranges(a: str | None, b: str | None) -> str | None:
    if not a or not b:
        return a or b or None
    x, y = parse_range(a), parse_range(b)
    if not x or not y:
        return a
    return format_range(x[0], x[1], y[2], y[3])


def verse_tag(verses: str) -> str:
    return "{" + verses + "}"


def parse_verse_tag(line: str) -> str | None:
    m = VERSE_TAG.match(line)
    return m.group(1) if m else None


def split_ref_label(label: str) -> tuple[str, str | None]:
    s = trim(label)
    gaps = list(re.finditer(f"{S}+", s))
    for n in range(1, min(3, len(gaps)) + 1):
        gap = gaps[-n]
        code = versions.KEY_BY_ABBR.get(s[gap.end() :])
        ref = s[: gap.start()]
        if code and re.search(r"\d\Z", ref):
            return ref, code
    return s, None


TITLE_REF = re.compile(r"^(.*\S)\s+(\d+)[:：](\S+)$")


def passages_title(labels: list[str], names: str) -> str:
    parts: list[str] = []
    last: tuple[str, str] | None = None
    for label in labels:
        bare = split_ref_label(label)[0]
        m = TITLE_REF.match(bare)
        here = (m.group(1), m.group(2)) if m else None
        if m and parts and last and here[0] == last[0]:
            parts[-1] += f", {m.group(3)}" if here == last else f"; {m.group(2)}:{m.group(3)}"
        else:
            parts.append(bare)
        last = here
    joined = "; ".join(parts)
    return f"{joined} {names}" if names and joined else joined


def with_version_code(ref: str, code: str, on: bool) -> str:
    bare = split_ref_label(ref)[0]
    return f"{bare} {versions.abbr(code)}" if on and bare and code else bare


def parse_header(line: str) -> tuple[str, bool] | None:
    m = HEADER.match(line)
    if not m:
        return None
    inner = trim(m.group(1))
    if inner.startswith("~"):
        return re.sub(rf"^{S}*~", "", m.group(1), count=1).lstrip(WS_CHARS), True
    return inner, False


def _verse_fields(verses: str | None, manual: bool, ref_per_slide: bool) -> dict[str, Any]:
    if not verses or manual:
        return {}
    return {"verses": verses, "refPerSlide": True} if ref_per_slide else {"verses": verses}


def _flush(
    found: list[dict[str, Any]],
    ref: str,
    lines: list[str],
    import_index: int,
    manual: bool,
    verses: str | None,
) -> None:
    content = trim("\n".join(lines))
    if content:
        found.append(
            {
                "ref": ref,
                "lines": content.split("\n"),
                "importIndex": max(0, import_index),
                "manual": manual,
                "verses": verses,
            }
        )


def parse_scripture_from_text(
    text: str, verses_per: int, ref_per_slide: bool = False
) -> list[dict[str, Any]]:
    slides: list[dict[str, Any]] = []
    inherited_ref = ""
    import_index = -1
    manual = False
    for segment in SEGMENT_SPLIT.split(text):
        found: list[dict[str, Any]] = []
        current_ref = inherited_ref
        current_lines: list[str] = []
        current_verses: str | None = None

        for line in segment.split("\n"):
            header = parse_header(line)
            tag = None if header else parse_verse_tag(line)
            if header:
                _flush(found, current_ref, current_lines, import_index, manual, current_verses)
                current_lines, current_verses = [], None
                current_ref = header[0]
                inherited_ref = current_ref
                import_index += 1
                manual = header[1]
            elif tag and current_verses is None and not trim("".join(current_lines)):
                current_verses = tag
            else:
                current_lines.append(line)
        _flush(found, current_ref, current_lines, import_index, manual, current_verses)

        for i in range(0, len(found), verses_per):
            group = found[i : i + verses_per]
            lines = [line for v in group for line in v["lines"]]
            if not lines:
                continue
            span: str | None = None
            for v in group:
                span = span_ranges(span, v["verses"])
            ref = trim(group[0]["ref"]) or None
            slide: dict[str, Any] = {
                "id": uid(),
                "kind": "scripture",
                "reference": ref,
                "lines": lines,
                "section": ref,
                "importIndex": group[0]["importIndex"],
            }
            if group[0]["manual"]:
                slide["manual"] = True
            slide.update(_verse_fields(span, group[0]["manual"], ref_per_slide))
            slides.append({k: v for k, v in slide.items() if v is not None})
    return slides


@dataclass
class Segment:
    text: str
    ref: str | None = None
    manual: bool = False
    verses: str | None = None


def scripture_segments(text: str) -> list[Segment]:
    out: list[Segment] = []
    for seg in SEGMENT_SPLIT.split(text):
        ref: str | None = None
        manual = False
        verses: str | None = None
        saw_content = False
        body: list[str] = []
        for line in seg.split("\n"):
            if not saw_content and verses is None:
                header = parse_header(line) if ref is None else None
                if header:
                    ref = header[0]
                    if header[1]:
                        manual = True
                    continue
                tag = parse_verse_tag(line)
                if tag:
                    verses = tag
                    continue
            if trim(line):
                saw_content = True
            body.append(line)
        out.append(Segment(trim("\n".join(body)), ref, manual, verses))
    return out


def _segment_verses(segs: dict[str, list[Segment]], keys: list[str], i: int) -> str | None:
    for v in keys:
        if i < len(segs[v]) and segs[v][i].verses:
            return segs[v][i].verses
    return None


def version_text_to_slides(
    by_version: dict[str, str], keys: list[str], ref_per_slide: bool = False
) -> list[dict[str, Any]]:
    primary = keys[0]
    segs = {v: scripture_segments(by_version.get(v, "")) for v in keys}
    count = max([len(segs[v]) for v in keys] + [0])
    slides: list[dict[str, Any]] = []
    last_ref: dict[str, str] = {}
    import_index = -1
    manual = False
    for i in range(count):
        texts: dict[str, str] = {}
        refs: dict[str, str] = {}
        primary_seg = segs[primary][i] if i < len(segs[primary]) else None
        if i == 0 or (primary_seg is not None and primary_seg.ref is not None):
            import_index += 1
            manual = bool(primary_seg and primary_seg.manual)
        for v in keys:
            seg = segs[v][i] if i < len(segs[v]) else None
            if seg is not None and seg.ref is not None:
                last_ref[v] = seg.ref
            ref = seg.ref if seg is not None and seg.ref is not None else last_ref.get(v, "")
            if trim(ref):
                refs[v] = trim(ref)
            t = trim(seg.text if seg else "")
            if t:
                texts[v] = t
        if not texts:
            continue
        reference = refs.get(primary) or (next(iter(refs.values())) if refs else None)
        slide: dict[str, Any] = {
            "id": uid(),
            "kind": "scripture",
            "reference": reference or None,
            "section": reference or None,
            "importIndex": max(0, import_index),
            "lines": [texts[primary]] if texts.get(primary) else [],
            "linesByVersion": texts,
        }
        if refs:
            slide["referencesByVersion"] = refs
        if manual:
            slide["manual"] = True
        slide.update(_verse_fields(_segment_verses(segs, keys, i), manual, ref_per_slide))
        slides.append({k: v for k, v in slide.items() if v is not None})
    return slides


def align_verses(
    primary: tuple[str, list[Verse]], secondary: tuple[str, list[Verse]]
) -> tuple[list[tuple[Verse, dict[str, str]]], int]:
    lookup = {f"{v.chapter}:{v.verse}": v.text for v in secondary[1]}
    unmatched = 0
    rows = []
    for v in primary[1]:
        by_version = {primary[0]: v.text}
        other = lookup.get(f"{v.chapter}:{v.verse}")
        if other:
            by_version[secondary[0]] = other
        else:
            unmatched += 1
        rows.append((v, by_version))
    return rows, unmatched


@dataclass
class Blocks:
    box1: str
    box2: str
    unmatched: int
    ref1: str


def import_blocks(
    fetch: Fetcher,
    query: str,
    v1: str,
    v2: str,
    per: int,
    keep_line_breaks: bool = False,
    version_refs: bool = True,
) -> Blocks:
    if v2:
        first = fetch_passage(fetch, query, v1, not keep_line_breaks)
        second = fetch_passage(fetch, query, v2, not keep_line_breaks)
        rows, unmatched = align_verses((v1, first.verses), (v2, second.verses))
        b1: list[str] = []
        b2: list[str] = []
        for i in range(0, len(rows), per):
            chunk = rows[i : i + per]
            t1 = " ".join(t for t in (r[1].get(v1, "") for r in chunk) if t)
            t2 = " ".join(t for t in (r[1].get(v2, "") for r in chunk) if t)
            tag = verse_tag(verse_range([r[0] for r in chunk]) or "")
            h1 = f"[{with_version_code(first.reference, v1, version_refs)}]\n" if i == 0 else ""
            h2 = f"[{with_version_code(second.reference, v2, version_refs)}]\n" if i == 0 else ""
            b1.append(f"{h1}{tag}\n{t1}")
            b2.append(f"{h2}{tag}\n{t2}")
        return Blocks("\n---\n".join(b1), "\n---\n".join(b2), unmatched, first.reference)
    passage = fetch_passage(fetch, query, v1, not keep_line_breaks)
    out: list[str] = []
    for i in range(0, len(passage.verses), per):
        chunk = passage.verses[i : i + per]
        group = " ".join(trim(x.text) for x in chunk)
        head = f"[{with_version_code(passage.reference, v1, version_refs)}]\n" if i == 0 else ""
        out.append(f"{head}{verse_tag(verse_range(chunk) or '')}\n{group}")
    return Blocks("\n---\n".join(out), "", 0, passage.reference)


def legacy_block(
    fetch: Fetcher,
    query: str,
    v1: str,
    per: int,
    keep_line_breaks: bool = False,
    version_refs: bool = True,
) -> tuple[str, str]:
    passage = fetch_passage(fetch, query, v1, not keep_line_breaks)
    labelled = with_version_code(passage.reference, v1, version_refs)
    parts: list[str] = []
    for i in range(0, len(passage.verses), per):
        if i > 0:
            parts.append("---")
        group = passage.verses[i : i + per]
        texts = " ".join(trim(v.text) for v in group)
        tag = verse_tag(verse_range(group) or "")
        parts.append(f"[{labelled}]\n{tag}\n{texts}" if i == 0 else f"{tag}\n{texts}")
    return "\n\n".join(parts), labelled


def join_blocks(prev: str, add: str) -> str:
    return f"{prev}\n---\n{add}" if trim(prev) and add else (trim(prev) or add)


@dataclass
class Built:
    title: str
    content: dict[str, Any]
    unmatched: int = 0
    notes: list[str] = field(default_factory=list)


def version_names(v1: str, v2: str) -> str:
    return f"{versions.abbr(v1)}{f' / {versions.abbr(v2)}' if v2 else ''}"


def scripture_item(
    fetch: Fetcher,
    references: list[str],
    keys: list[str],
    verses_per_slide: int = 1,
    keep_line_breaks: bool = False,
) -> Built:
    v1 = keys[0]
    v2 = keys[1] if len(keys) > 1 else ""
    if not v2:
        text = ""
        labels: list[str] = []
        for query in references:
            block, labelled = legacy_block(fetch, query, v1, verses_per_slide, keep_line_breaks)
            labels.append(labelled)
            text = f"{text}\n\n---\n\n{block}" if trim(text) else block
        title = passages_title(labels, versions.abbr(v1))
        return Built(title, {"slides": parse_scripture_from_text(text, verses_per_slide)})
    per = min(verses_per_slide, 2)
    box1 = box2 = ""
    unmatched = 0
    imports: list[str] = []
    labels: list[str] = []
    for query in references:
        b = import_blocks(fetch, query, v1, v2, per, keep_line_breaks)
        box1 = join_blocks(box1, b.box1)
        box2 = join_blocks(box2, b.box2)
        imports.append(query)
        labels.append(b.ref1)
        unmatched += b.unmatched
    title = passages_title(labels, version_names(v1, v2))
    slides = version_text_to_slides({v1: box1, v2: box2}, [v1, v2])
    content = {"slides": slides, "versions": [v1, v2], "scriptureImports": imports}
    return Built(title, content, unmatched)


def message_passage(
    fetch: Fetcher,
    existing: list[dict[str, Any]],
    query: str,
    keys: list[str],
    verses_per_slide: int = 1,
    keep_line_breaks: bool = False,
) -> tuple[list[dict[str, Any]], int]:
    v1 = keys[0]
    v2 = keys[1] if len(keys) > 1 else ""
    per = min(verses_per_slide, 2) if v2 else verses_per_slide
    b = import_blocks(fetch, query, v1, v2, per, keep_line_breaks)
    built = (
        version_text_to_slides({v1: b.box1, v2: b.box2}, keys)
        if v2
        else parse_scripture_from_text(b.box1, per)
    )
    next_index = max([s.get("importIndex", 0) for s in existing] + [-1]) + 1
    return [{**s, "importIndex": next_index} for s in built], b.unmatched
