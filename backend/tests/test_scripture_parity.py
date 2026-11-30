import json
import subprocess
import sys
from pathlib import Path

import pytest

from app.features.scripture import builder, versions
from app.features.scripture.passages import Fetcher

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


def test_backend_catalogue_matches_the_apps():
    script = Path(__file__).parents[1] / "scripts" / "scripture_catalog.py"
    assert subprocess.run([sys.executable, str(script), "--check"]).returncode == 0


def test_section_keys_match_the_apps():
    from app.features.agents.sections import section_keys

    here = Path(__file__).parent / "fixtures"
    cases = json.loads((here / "sections.json").read_text())
    expected = json.loads((here / "sections-expected.json").read_text())
    assert {name: section_keys(slides) for name, slides in cases.items()} == expected
