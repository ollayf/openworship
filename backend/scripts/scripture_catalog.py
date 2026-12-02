import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "frontend" / "src" / "lib" / "youversion-catalog.json"
TARGET = ROOT / "backend" / "app" / "features" / "scripture" / "catalog.py"


def render() -> str:
    bibles = json.loads(SOURCE.read_text())["bibles"]
    rows = "\n".join(
        f"    ({i}, {json.dumps(tag, ensure_ascii=False)}, {json.dumps(abbr, ensure_ascii=False)}),"
        for i, tag, abbr in bibles
    )
    return f"YV_BIBLES: tuple[tuple[int, str, str], ...] = (\n{rows}\n)\n"


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        sys.exit(0 if TARGET.read_text() == render() else 1)
    TARGET.write_text(render())
