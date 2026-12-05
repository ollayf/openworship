import json
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "frontend" / "src" / "lib" / "youversion-catalog.json"
NAMES = ROOT / "frontend" / "src" / "lib" / "youversion-names.json"
TARGET = ROOT / "backend" / "app" / "features" / "scripture" / "catalog.py"
TITLES = ROOT / "backend" / "app" / "features" / "scripture" / "catalog_titles.py"


def render() -> str:
    bibles = json.loads(SOURCE.read_text())["bibles"]
    rows = "\n".join(
        f"    ({i}, {json.dumps(tag, ensure_ascii=False)}, {json.dumps(abbr, ensure_ascii=False)}),"
        for i, tag, abbr in bibles
    )
    return f"YV_BIBLES: tuple[tuple[int, str, str], ...] = (\n{rows}\n)\n"


TITLE_COLUMNS = 84


def _short(title: str) -> str:
    kept, width = "", 0
    for c in title:
        width += 2 if unicodedata.east_asian_width(c) in "WF" else 1
        if width > TITLE_COLUMNS - 1:
            return kept.rstrip() + "…"
        kept += c
    return kept


def render_titles() -> str:
    titles = json.loads(NAMES.read_text())["titles"]
    rows = "\n".join(
        f"    {int(i)}: {json.dumps(_short((pair[1] or pair[0]).strip()), ensure_ascii=False)},"
        for i, pair in sorted(titles.items(), key=lambda kv: int(kv[0]))
        if (pair[1] or pair[0]).strip()
    )
    return f"YV_TITLES: dict[int, str] = {{\n{rows}\n}}\n"


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        same = TARGET.read_text() == render() and TITLES.read_text() == render_titles()
        sys.exit(0 if same else 1)
    TARGET.write_text(render())
    TITLES.write_text(render_titles())
