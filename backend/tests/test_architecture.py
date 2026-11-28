import ast
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"


def imports(path: Path) -> set[str]:
    tree = ast.parse(path.read_text())
    found: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            found.update(a.name for a in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            found.add(node.module)
    return found


def test_only_adapters_talk_to_supabase():
    for path in APP.rglob("*.py"):
        if "adapters" in path.parts:
            continue
        assert not any("supabase" in m for m in imports(path) if not m.startswith("app.")), path
        text = path.read_text()
        assert (
            "supabase.co" not in text and "/realtime/v1" not in text and "/storage/v1" not in text
        ), path


def test_adapters_do_not_import_features():
    for path in (APP / "adapters").rglob("*.py"):
        assert not any(m.startswith("app.features") for m in imports(path)), path


def test_routers_hold_no_rules():
    for path in (APP / "features").rglob("router.py"):
        mods = imports(path)
        assert "sqlalchemy" not in mods and not any(m.endswith(".models") for m in mods), path


def test_public_feature_only_reads():
    for path in (APP / "features" / "public").glob("*.py"):
        text = path.read_text()
        for word in (
            ".add(",
            ".delete(",
            "commit()",
            "@router.post",
            "@router.put",
            "@router.patch",
        ):
            assert word not in text, (path, word)
