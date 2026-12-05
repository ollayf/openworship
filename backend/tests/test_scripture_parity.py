import json
import subprocess
import sys
from pathlib import Path

import pytest

from app.features.scripture import builder, versions
from app.features.scripture.passages import Fetcher, fetch_passage

FIXTURES = Path(__file__).parent / "fixtures" / "scripture"
INPUTS = json.loads((FIXTURES / "inputs.json").read_text())
CASES = json.loads((FIXTURES / "cases.json").read_text())
EXPECTED = json.loads((FIXTURES / "expected.json").read_text())


def fixture_get(
    source: str, path: str, params: dict[str, str], timeout: float = 20
) -> tuple[int, bytes]:
    if source == "youversion" and params != {"format": "html"}:
        return 404, b"{}"
    found = INPUTS[source].get(path)
    if found is None:
        return 404, b"{}"
    return 200, json.dumps(found).encode()


def without_ids(slides):
    return [{k: v for k, v in s.items() if k != "id"} for s in slides]


def build(case):
    fetch = Fetcher(fixture_get)
    keys = [versions.resolve(v).key for v in case["versions"]]
    per = case.get("verses_per_slide", 1)
    keep = bool(case.get("keep_line_breaks"))
    if case["kind"] == "message":
        slides = [{"id": "p1", "kind": "point", "pointType": "statement", "lines": ["Welcome"]}]
        for query in case["references"]:
            built, _ = builder.message_passage(fetch, slides, query, keys, per, keep)
            slides = slides + built
        return {"slides": without_ids(slides)}
    made = builder.scripture_item(fetch, case["references"], keys, per, keep)
    return {
        "title": made.title,
        "content": {**made.content, "slides": without_ids(made.content["slides"])},
    }


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_backend_builds_what_the_app_builds(case):
    assert build(case) == EXPECTED[case["name"]]


def test_every_case_has_an_expected_document():
    assert sorted(EXPECTED) == sorted(c["name"] for c in CASES)


def test_slide_ids_are_new_each_time():
    case = CASES[0]
    fetch = Fetcher(fixture_get)
    a = builder.scripture_item(fetch, case["references"], ["ESV"]).content["slides"]
    b = builder.scripture_item(fetch, case["references"], ["ESV"]).content["slides"]
    assert a[0]["id"] != b[0]["id"] and len(a[0]["id"]) == 8


def test_only_nkjv_swaps_the_titles_bolls_gives_for_the_apps_book_names():
    asked: list[str] = []
    titles = {
        19: "The Book of PSALMS",
        22: "The SONG OF SOLOMON",
        43: "The Gospel According to JOHN",
    }
    psalm = {"ESV": "Psalm", "NLT": "Psalm", "NRSVCE": "Psalm", "KJV": "Psalms", "MSG": "Psalms"}

    def get(source: str, path: str, params: dict[str, str], timeout: float = 20):
        asked.append(path)
        if path.startswith("get-books/"):
            code = path.split("/")[1]
            if code == "RNKSV":
                names = {43: "\uc694\ud55c\ubcf5\uc74c"}
            elif code == "NKJV":
                names = titles
            else:
                names = {19: psalm[code], 22: "Song of Solomon", 43: "John"}
            books = [{"bookid": book_id, "name": name} for book_id, name in names.items()]
            return 200, json.dumps(books).encode()
        rows = [
            {"verse": 16, "text": "For God so loved the world."},
            {"verse": 17, "text": "For God did not send his Son."},
        ]
        return 200, json.dumps(rows).encode()

    def reference(ref: str, code: str) -> str:
        return fetch_passage(Fetcher(get), ref, code).reference

    assert reference("John 3:16-17", "NKJV") == "John 3:16-17"
    assert reference("Ps 23:16", "NKJV") == "Psalm 23:16"
    assert reference("Song 2:16", "NKJV") == "Song of Solomon 2:16"
    assert reference("1 Cor 13:16", "NKJV") == "1 Corinthians 13:16"
    assert not [path for path in asked if path.startswith("get-books/")]

    for code, name in psalm.items():
        assert reference("Psalm 23:16", code) == f"{name} 23:16"
        assert reference("John 3:16-17", code) == "John 3:16-17"
        assert reference("Song 2:16", code) == "Song of Solomon 2:16"
    assert reference("1 Cor 13:16", "ESV") == "1 Corinthians 13:16"
    assert reference("John 3:16-17", "RNKSV") == "\uc694\ud55c\ubcf5\uc74c 3:16-17"


def test_backend_catalogue_matches_the_apps():
    script = Path(__file__).parents[1] / "scripts" / "scripture_catalog.py"
    assert subprocess.run([sys.executable, str(script), "--check"]).returncode == 0


def test_section_keys_match_the_apps():
    from app.features.agents.sections import section_keys

    here = Path(__file__).parent / "fixtures"
    cases = json.loads((here / "sections.json").read_text())
    expected = json.loads((here / "sections-expected.json").read_text())
    assert {name: section_keys(slides) for name, slides in cases.items()} == expected


def test_references_are_split_and_read_as_the_app_reads_them():
    from app.features.scripture.passages import parse_reference, split_references

    cases = json.loads((FIXTURES / "references.json").read_text())
    for given, expected in cases["split"].items():
        assert split_references(given) == expected, given
    for given, expected in cases["parse"].items():
        found = parse_reference(given)
        shown = found and [
            found.book_id,
            found.start_chapter,
            found.start_verse,
            found.end_chapter,
            found.end_verse,
            found.whole_chapter,
        ]
        assert shown == expected, given


def test_a_busy_bible_service_is_tried_again_briefly(monkeypatch):
    import pytest

    from app.features.scripture import passages

    pauses = []
    monkeypatch.setattr(passages.time, "sleep", pauses.append)
    answers = [(429, b""), (429, b"")]

    def busy_then_fine(source, path, params, timeout=20):
        return answers.pop(0) if answers else fixture_get(source, path, params)

    found = fetch_passage(Fetcher(busy_then_fine), "John 3:16", "ESV")
    assert found.reference.startswith("John 3:16") and pauses == [0.5, 1.5]

    calls = []

    def always_busy(source, path, params, timeout=20):
        calls.append(path)
        return 429, b""

    pauses.clear()
    passages.KEPT.clear()
    with pytest.raises(passages.PassageError, match="Try again in a few seconds"):
        fetch_passage(Fetcher(always_busy), "John 3:17", "ESV")
    assert len(calls) == 3 and pauses == [0.5, 1.5]

    calls.clear()
    pauses.clear()
    with pytest.raises(passages.PassageError, match="busy"):
        fetch_passage(Fetcher(always_busy, budget=1.4), "John 3:17", "ESV")
    assert len(calls) == 1 and pauses == []


def test_fetched_chapters_are_kept_for_the_next_call():
    from app.features.scripture import passages

    calls = []

    def counted(source, path, params, timeout=20):
        calls.append(path)
        return fixture_get(source, path, params)

    fetch_passage(Fetcher(counted), "John 3:16", "ESV")
    fetched = len(calls)
    assert fetched >= 1
    fetch_passage(Fetcher(counted), "John 3:17-18", "ESV")
    assert len(calls) == fetched
    for key, (at, value) in list(passages.KEPT.found.items()):
        passages.KEPT.found[key] = (at - passages.KEEP_SECONDS - 1, value)
    fetch_passage(Fetcher(counted), "John 3:16", "ESV")
    assert len(calls) == 2 * fetched


def test_at_most_so_many_chapters_are_kept():
    from app.features.scripture import passages

    kept = passages.Kept()
    for n in range(passages.KEEP_MOST + 5):
        kept.put(str(n), n)
    assert len(kept.found) == passages.KEEP_MOST
    assert kept.get("0") is None and kept.get(str(passages.KEEP_MOST + 4)) == passages.KEEP_MOST + 4
