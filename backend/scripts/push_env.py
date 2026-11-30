import json
import os
import secrets
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
ENVIRONMENTS = {"dev": "openworship-dev", "production": "openworship"}
REQUIRED = (
    "OW_DATABASE_URL",
    "OW_SUPABASE_URL",
    "OW_SUPABASE_PUBLISHABLE_KEY",
    "OW_SUPABASE_SECRET_KEY",
    "OW_PUBLIC_ORIGIN",
)
NOT_SHARED = (*REQUIRED, "CRON_SECRET", "VERCEL_PROJECT_ID")
LOCAL_ONLY = ("VERCEL_", "OW_TEST_")
SENSITIVE = ("SECRET", "PASSWORD", "TOKEN", "DATABASE_URL", "APP_KEY")
GITHUB_SECRETS = ("VERCEL_TOKEN", "VERCEL_ORG_ID", "VERCEL_PROJECT_ID", "OW_DATABASE_URL")


class Stop(Exception):
    pass


def parse_env(text: str) -> dict[str, str]:
    values = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.removeprefix("export ").strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        values[key] = value
    return values


def read_env(path: Path) -> dict[str, str]:
    if not path.exists():
        raise Stop(f"{path.name} is missing from {path.parent}; fill it in first")
    return parse_env(path.read_text())


def check(name: str, values: dict[str, str], backend: Path) -> None:
    if values.get("OW_MODE") != "supabase":
        raise Stop(f".env.{name} must say OW_MODE=supabase")
    missing = [k for k in REQUIRED if not values.get(k)]
    if missing:
        raise Stop(f".env.{name} has no value for {', '.join(missing)}")
    for other in ENVIRONMENTS:
        path = backend / f".env.{other}"
        if other == name or not path.exists():
            continue
        theirs = parse_env(path.read_text())
        shared = [k for k in NOT_SHARED if values.get(k) and values.get(k) == theirs.get(k)]
        if shared:
            raise Stop(
                f".env.{name} shares {', '.join(shared)} with .env.{other}; they must differ"
            )


def ensure_cron_secret(name: str, values: dict[str, str], path: Path) -> bool:
    if values.get("CRON_SECRET"):
        return False
    values["CRON_SECRET"] = secrets.token_urlsafe(32)
    lines = [
        ln for ln in path.read_text().splitlines() if not ln.strip().startswith("CRON_SECRET=")
    ]
    lines.append(f"CRON_SECRET={values['CRON_SECRET']}")
    path.write_text("\n".join(lines) + "\n")
    return True


class Runner:
    def __init__(self, hidden: list[str], cwd: Path):
        self.hidden = sorted((v for v in hidden if len(v) >= 4), key=len, reverse=True)
        self.cwd = cwd

    def __call__(self, args: list[str], stdin: str | None = None, ok_to_fail: bool = False) -> str:
        res = subprocess.run(args, input=stdin or "", capture_output=True, text=True, cwd=self.cwd)
        if res.returncode != 0 and not ok_to_fail:
            shown = [a for a in args if a not in self.hidden]
            raise Stop(f"{' '.join(shown[:4])} failed:\n{self.hide(res.stderr or res.stdout)}")
        return res.stdout if res.returncode == 0 else ""

    def hide(self, text: str) -> str:
        for value in self.hidden:
            text = text.replace(value, "***")
        return text.strip()


def vercel_ids(run: Runner, project: str, auth: list[str], values: dict[str, str]) -> None:
    if values.get("VERCEL_ORG_ID") and values.get("VERCEL_PROJECT_ID"):
        return
    raw = run(["vercel", "project", "inspect", project, "--json", *auth])
    info = json.loads(raw)
    values.setdefault("VERCEL_PROJECT_ID", info.get("id", ""))
    org = info.get("accountId") or info.get("orgId") or info.get("ownerId") or ""
    values.setdefault("VERCEL_ORG_ID", org)
    if not values["VERCEL_PROJECT_ID"] or not values["VERCEL_ORG_ID"]:
        raise Stop(
            f"could not read the ids of Vercel project {project}; "
            "add VERCEL_ORG_ID and VERCEL_PROJECT_ID"
        )


def push(name: str, backend: Path = BACKEND) -> list[str]:
    if name not in ENVIRONMENTS:
        raise Stop(f"usage: push_env.py <{'|'.join(ENVIRONMENTS)}>")
    path = backend / f".env.{name}"
    values = read_env(path)
    check(name, values, backend)
    report = []
    if ensure_cron_secret(name, values, path):
        report.append(f"Generated CRON_SECRET and saved it in .env.{name}")
    if not values.get("VERCEL_TOKEN") and os.environ.get("VERCEL_TOKEN"):
        values["VERCEL_TOKEN"] = os.environ["VERCEL_TOKEN"]
    if not values.get("VERCEL_TOKEN"):
        raise Stop(f"add VERCEL_TOKEN to .env.{name}; GitHub needs it to deploy")

    run = Runner(list(values.values()), backend.parent)
    project = values.get("VERCEL_PROJECT_NAME") or ENVIRONMENTS[name]
    auth = ["--token", values["VERCEL_TOKEN"]]
    if values.get("VERCEL_ORG_ID"):
        auth += ["--scope", values["VERCEL_ORG_ID"]]
    vercel_ids(run, project, auth, values)

    on_vercel = [k for k, v in values.items() if v and not k.startswith(LOCAL_ONLY)]
    for key in on_vercel:
        kind = "--sensitive" if any(s in key for s in SENSITIVE) else "--no-sensitive"
        run(
            ["vercel", "env", "add", key, "--environment", "production", "--project", project]
            + [kind, "--force", "--yes", *auth],
            stdin=values[key],
        )
    report.append(f"Vercel project {project}, production: set {', '.join(on_vercel)}")

    repo = run(["gh", "repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]).strip()
    if not run(["gh", "api", f"repos/{repo}/environments/{name}"], ok_to_fail=True):
        run(["gh", "api", "--method", "PUT", f"repos/{repo}/environments/{name}"])
        report.append(f"GitHub {repo}: created environment {name}")
    for key in GITHUB_SECRETS:
        run(["gh", "secret", "set", key, "--env", name, "--repo", repo], stdin=values[key])
    site = values.get("VITE_SITE_URL") or values["OW_PUBLIC_ORIGIN"]
    run(["gh", "variable", "set", "VITE_SITE_URL", "--env", name, "--repo", repo], stdin=site)
    report.append(
        f"GitHub {repo}, environment {name}: set secrets {', '.join(GITHUB_SECRETS)}"
        " and variable VITE_SITE_URL"
    )
    return report


def main(argv: list[str], backend: Path = BACKEND) -> int:
    try:
        for line in push(argv[0] if len(argv) == 1 else "", backend):
            print(line)
    except Stop as e:
        print(f"push_env: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
