import json
import os
import sys
from pathlib import Path

import push_env
import pytest

FAKE_TOOL = """#!{python}
import json, os, sys
from pathlib import Path
args = sys.argv[1:]
stdin = sys.stdin.read()
tool = Path(sys.argv[0]).name
with open(os.environ["FAKE_LOG"], "a") as f:
    ids = {{k: os.environ.get(k) for k in ("VERCEL_ORG_ID", "VERCEL_PROJECT_ID")}}
    f.write(json.dumps({{"tool": tool, "args": args, "stdin": stdin, "ids": ids}}) + "\\n")
fail = os.environ.get("FAKE_FAIL")
if fail and fail in args:
    print("could not save " + stdin, file=sys.stderr)
    sys.exit(1)
if tool == "gh" and args[:2] == ["repo", "view"]:
    print("ollayf/openworship")
elif tool == "gh" and args[0] == "api" and "--method" not in args:
    if os.environ.get("FAKE_ENV_MISSING"):
        print("HTTP 404", file=sys.stderr)
        sys.exit(1)
    print("{{}}")
"""

DEV = {
    "OW_MODE": "supabase",
    "OW_PUBLIC_ORIGIN": "https://openworship-dev.vercel.app",
    "OW_DATABASE_URL": "postgresql://dev:dev-db-pass@db.dev.test/pg",  # check-commit: fake-secret
    "OW_SUPABASE_URL": "https://devref.supabase.test",
    "OW_SUPABASE_PUBLISHABLE_KEY": "sb_publishable_devkey",
    "OW_SUPABASE_SECRET_KEY": "sb_secret_devsecretvalue",  # check-commit: fake-secret
    "OW_SENTRY_DSN": "",
    "VERCEL_TOKEN": "vercel-token-value-dev",  # check-commit: fake-secret
    "OW_TEST_EMAIL": "tester@example.test",
}


KEPT_CRON = "existing-cron-value"  # check-commit: fake-secret
SHELL_TOKEN = "shell-token-value"  # check-commit: fake-secret


def write_env(path: Path, values: dict[str, str]) -> None:
    path.write_text("".join(f"{k}={v}\n" for k, v in values.items()))


@pytest.fixture
def world(tmp_path, monkeypatch):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    for tool in ("vercel", "gh"):
        exe = bin_dir / tool
        exe.write_text(FAKE_TOOL.format(python=sys.executable))
        exe.chmod(0o755)
    log = tmp_path / "calls.jsonl"
    monkeypatch.setenv("PATH", f"{bin_dir}{os.pathsep}{os.environ['PATH']}")
    monkeypatch.setenv("FAKE_LOG", str(log))
    for key in ("VERCEL_TOKEN", "VERCEL_ORG_ID", "VERCEL_PROJECT_ID"):
        monkeypatch.delenv(key, raising=False)
    backend = tmp_path / "backend"
    backend.mkdir()
    (tmp_path / ".vercel").mkdir()
    (tmp_path / ".vercel" / "project.json").write_text(
        json.dumps({"orgId": "team_abc", "projectId": "prj_prod999"})
    )
    lookups = []

    def get_json(url: str, token: str) -> dict:
        lookups.append((url, token))
        return {"id": "prj_dev123"}

    monkeypatch.setattr(push_env, "get_json", get_json)

    def calls() -> list[dict]:
        if not log.exists():
            return []
        return [json.loads(line) for line in log.read_text().splitlines()]

    calls.lookups = lookups
    return backend, calls


def vercel_sets(calls) -> dict[str, tuple[str, list[str]]]:
    return {
        c["args"][2]: (c["stdin"], c["args"])
        for c in calls()
        if c["tool"] == "vercel" and c["args"][:2] == ["env", "add"]
    }


def gh_sets(calls, kind: str) -> dict[str, str]:
    return {
        c["args"][2]: c["stdin"]
        for c in calls()
        if c["tool"] == "gh" and c["args"][:2] == [kind, "set"]
    }


def test_sets_vercel_and_github_for_dev(world, capsys):
    backend, calls = world
    write_env(backend / ".env.dev", DEV)

    push_env.push("dev", backend)

    on_vercel = vercel_sets(calls)
    assert set(on_vercel) == {
        "OW_MODE",
        "OW_PUBLIC_ORIGIN",
        "OW_DATABASE_URL",
        "OW_SUPABASE_URL",
        "OW_SUPABASE_PUBLISHABLE_KEY",
        "OW_SUPABASE_SECRET_KEY",
        "CRON_SECRET",
    }
    assert on_vercel["OW_SUPABASE_SECRET_KEY"][0] == DEV["OW_SUPABASE_SECRET_KEY"]
    assert "--sensitive" in on_vercel["OW_SUPABASE_SECRET_KEY"][1]
    assert "--no-sensitive" in on_vercel["OW_SUPABASE_URL"][1]
    assert all("--project" not in args for _, args in on_vercel.values())
    assert all(
        args[args.index("--environment") + 1] == "production" for _, args in on_vercel.values()
    )

    assert gh_sets(calls, "secret") == {
        "VERCEL_TOKEN": DEV["VERCEL_TOKEN"],
        "VERCEL_ORG_ID": "team_abc",
        "VERCEL_PROJECT_ID": "prj_dev123",
        "OW_DATABASE_URL": DEV["OW_DATABASE_URL"],
    }
    assert gh_sets(calls, "variable") == {"VITE_SITE_URL": "https://openworship-dev.vercel.app"}
    for c in calls():
        if c["tool"] == "gh" and c["args"][1] == "set":
            assert c["args"][c["args"].index("--env") + 1] == "dev"
            assert c["args"][c["args"].index("--repo") + 1] == "ollayf/openworship"


def test_never_prints_a_value(world, capsys):
    backend, _ = world
    write_env(backend / ".env.dev", DEV)

    assert push_env.main(["dev"], backend) == 0

    out = capsys.readouterr()
    printed = out.out + out.err
    cron = push_env.parse_env((backend / ".env.dev").read_text())["CRON_SECRET"]
    for value in [*(v for v in DEV.values() if len(v) > 8), cron, "prj_dev123", "team_abc"]:
        assert value not in printed
    assert "OW_SUPABASE_SECRET_KEY" in printed
    assert "VITE_SITE_URL" in printed


def test_values_never_go_on_the_command_line(world):
    backend, calls = world
    write_env(backend / ".env.dev", DEV)

    push_env.push("dev", backend)

    secret_values = [DEV["OW_SUPABASE_SECRET_KEY"], DEV["OW_DATABASE_URL"]]
    for c in calls():
        assert not any(v in c["args"] for v in secret_values)


def test_generates_and_keeps_cron_secret(world):
    backend, calls = world
    write_env(backend / ".env.dev", DEV)

    report = push_env.push("dev", backend)

    saved = push_env.parse_env((backend / ".env.dev").read_text())
    assert len(saved["CRON_SECRET"]) >= 32
    assert vercel_sets(calls)["CRON_SECRET"][0] == saved["CRON_SECRET"]
    assert "Generated CRON_SECRET and saved it in .env.dev" in report

    push_env.push("dev", backend)
    assert (
        push_env.parse_env((backend / ".env.dev").read_text())["CRON_SECRET"]
        == saved["CRON_SECRET"]
    )


def test_keeps_an_existing_cron_secret(world):
    backend, calls = world
    write_env(backend / ".env.dev", {**DEV, "CRON_SECRET": KEPT_CRON})

    report = push_env.push("dev", backend)

    assert vercel_sets(calls)["CRON_SECRET"][0] == KEPT_CRON
    assert not any("Generated" in line for line in report)


def test_creates_the_github_environment_when_missing(world, monkeypatch):
    backend, calls = world
    write_env(backend / ".env.dev", DEV)
    monkeypatch.setenv("FAKE_ENV_MISSING", "1")

    report = push_env.push("dev", backend)

    created = [c for c in calls() if c["tool"] == "gh" and "--method" in c["args"]]
    assert [c["args"] for c in created] == [
        ["api", "--method", "PUT", "repos/ollayf/openworship/environments/dev"]
    ]
    assert "GitHub ollayf/openworship: created environment dev" in report


def test_leaves_an_existing_github_environment(world):
    backend, calls = world
    write_env(backend / ".env.dev", DEV)

    push_env.push("dev", backend)

    assert not [c for c in calls() if c["tool"] == "gh" and "--method" in c["args"]]


def test_finds_the_project_id_through_the_rest_api(world):
    backend, calls = world
    write_env(backend / ".env.dev", DEV)

    push_env.push("dev", backend)

    assert calls.lookups == [
        (
            "https://api.vercel.com/v9/projects/openworship-dev?teamId=team_abc",
            DEV["VERCEL_TOKEN"],
        )
    ]


def test_vercel_runs_with_the_ids_in_its_environment(world):
    backend, calls = world
    write_env(backend / ".env.dev", DEV)

    push_env.push("dev", backend)

    vercel = [c for c in calls() if c["tool"] == "vercel"]
    assert vercel
    for c in vercel:
        assert c["ids"] == {"VERCEL_ORG_ID": "team_abc", "VERCEL_PROJECT_ID": "prj_dev123"}
        assert "--scope" not in c["args"]
        assert "--project" not in c["args"]


def test_ids_from_the_shell_win_over_the_linked_project(world, monkeypatch):
    backend, calls = world
    write_env(backend / ".env.dev", DEV)
    monkeypatch.setenv("VERCEL_ORG_ID", "team_shell")
    monkeypatch.setenv("VERCEL_PROJECT_ID", "prj_shell")

    push_env.push("dev", backend)

    assert calls.lookups == []
    assert gh_sets(calls, "secret")["VERCEL_ORG_ID"] == "team_shell"
    assert gh_sets(calls, "secret")["VERCEL_PROJECT_ID"] == "prj_shell"


def test_uses_ids_from_the_file(world):
    backend, calls = world
    write_env(
        backend / ".env.dev", {**DEV, "VERCEL_ORG_ID": "team_file", "VERCEL_PROJECT_ID": "prj_file"}
    )

    push_env.push("dev", backend)

    assert calls.lookups == []
    assert gh_sets(calls, "secret")["VERCEL_PROJECT_ID"] == "prj_file"
    assert all(c["ids"]["VERCEL_ORG_ID"] == "team_file" for c in calls() if c["tool"] == "vercel")


def test_refuses_when_no_team_is_known(world):
    backend, calls = world
    write_env(backend / ".env.dev", DEV)
    (backend.parent / ".vercel" / "project.json").unlink()

    with pytest.raises(push_env.Stop, match="VERCEL_ORG_ID"):
        push_env.push("dev", backend)
    assert calls() == []
    assert calls.lookups == []


def test_a_refused_lookup_names_the_status_and_hides_the_token(monkeypatch):
    def refuse(request, timeout):
        assert request.get_header("Authorization") == "Bearer vercel-token-value-dev"
        raise push_env.urllib.error.HTTPError(request.full_url, 403, "Forbidden", {}, None)

    monkeypatch.setattr(push_env.urllib.request, "urlopen", refuse)

    with pytest.raises(push_env.Stop) as stop:
        push_env.get_json("https://api.vercel.com/v9/projects/x?teamId=t", DEV["VERCEL_TOKEN"])

    assert "403" in str(stop.value)
    assert DEV["VERCEL_TOKEN"] not in str(stop.value)


def test_a_region_line_picks_where_the_backend_runs(world):
    backend, calls = world
    write_env(backend / ".env.dev", {**DEV, "VERCEL_REGION": "sin1"})

    report = push_env.push("dev", backend)

    assert gh_sets(calls, "variable")["VERCEL_REGION"] == "sin1"
    assert "VERCEL_REGION" not in vercel_sets(calls)
    assert "GitHub ollayf/openworship, environment dev: the backend runs in sin1" in report


def test_without_a_region_line_the_deploy_uses_vercel_json(world):
    backend, calls = world
    write_env(backend / ".env.dev", DEV)

    report = push_env.push("dev", backend)

    deleted = [
        c["args"] for c in calls() if c["tool"] == "gh" and c["args"][:2] == ["variable", "delete"]
    ]
    assert deleted == [
        ["variable", "delete", "VERCEL_REGION", "--env", "dev", "--repo", "ollayf/openworship"]
    ]
    assert "VERCEL_REGION" not in gh_sets(calls, "variable")
    assert any("vercel.json's region" in line for line in report)


def test_refuses_a_region_that_is_not_a_vercel_region(world):
    backend, calls = world
    write_env(backend / ".env.dev", {**DEV, "VERCEL_REGION": "Singapore"})

    with pytest.raises(push_env.Stop, match="VERCEL_REGION"):
        push_env.push("dev", backend)
    assert calls() == []


def test_token_may_come_from_the_shell(world, monkeypatch):
    backend, calls = world
    write_env(backend / ".env.dev", {k: v for k, v in DEV.items() if k != "VERCEL_TOKEN"})
    monkeypatch.setenv("VERCEL_TOKEN", SHELL_TOKEN)

    push_env.push("dev", backend)

    assert gh_sets(calls, "secret")["VERCEL_TOKEN"] == SHELL_TOKEN


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"OW_MODE": "local"}, "OW_MODE=supabase"),
        ({"OW_SUPABASE_SECRET_KEY": ""}, "no value for OW_SUPABASE_SECRET_KEY"),
        ({"VERCEL_TOKEN": ""}, "add VERCEL_TOKEN"),
    ],
)
def test_refuses_an_incomplete_file(world, change, message):
    backend, calls = world
    write_env(backend / ".env.dev", {**DEV, **change})

    with pytest.raises(push_env.Stop, match=message):
        push_env.push("dev", backend)
    assert calls() == []


def test_refuses_dev_that_shares_a_key_with_production(world):
    backend, calls = world
    write_env(backend / ".env.dev", DEV)
    write_env(
        backend / ".env.production",
        {
            **DEV,
            "OW_PUBLIC_ORIGIN": "https://openworship.vercel.app",
            "OW_SUPABASE_URL": "https://p.test",
        },
    )

    with pytest.raises(push_env.Stop, match="shares OW_DATABASE_URL, OW_SUPABASE_PUBLISHABLE_KEY"):
        push_env.push("dev", backend)
    assert calls() == []


def test_refuses_a_missing_file_and_an_unknown_name(world, capsys):
    backend, calls = world

    with pytest.raises(push_env.Stop, match=r"\.env\.dev is missing"):
        push_env.push("dev", backend)
    with pytest.raises(push_env.Stop, match="usage"):
        push_env.push("prod", backend)
    assert push_env.main([], backend) == 1
    assert calls() == []


def test_a_failing_tool_stops_without_showing_the_value(world, monkeypatch, capsys):
    backend, _ = world
    write_env(backend / ".env.dev", DEV)
    monkeypatch.setenv("FAKE_FAIL", "OW_SUPABASE_SECRET_KEY")

    with pytest.raises(push_env.Stop) as stop:
        push_env.push("dev", backend)

    assert "vercel env add OW_SUPABASE_SECRET_KEY failed" in str(stop.value)
    assert DEV["OW_SUPABASE_SECRET_KEY"] not in str(stop.value)
    assert DEV["VERCEL_TOKEN"] not in str(stop.value)
