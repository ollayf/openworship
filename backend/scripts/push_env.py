import json
import os
import re
import secrets
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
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
    def __init__(self, hidden: list[str], cwd: Path, env: dict[str, str]):
        self.hidden = sorted((v for v in hidden if len(v) >= 4), key=len, reverse=True)
        self.cwd = cwd
        self.env = {**os.environ, **env}

    def __call__(self, args: list[str], stdin: str | None = None, ok_to_fail: bool = False) -> str:
        res = subprocess.run(
            args, input=stdin or "", capture_output=True, text=True, cwd=self.cwd, env=self.env
        )
        if res.returncode != 0 and not ok_to_fail:
            shown = [a for a in args if a not in self.hidden]
            raise Stop(f"{' '.join(shown[:4])} failed:\n{self.hide(res.stderr or res.stdout)}")
        return res.stdout if res.returncode == 0 else ""

    def hide(self, text: str) -> str:
        for value in self.hidden:
            text = text.replace(value, "***")
        return text.strip()


def get_json(url: str, token: str) -> dict:
    request = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"})
    try:
        with urllib.request.urlopen(request, timeout=30) as res:
            return json.load(res)
    except urllib.error.HTTPError as e:
        raise Stop(f"Vercel answered {e.code} when looking up the project") from None
    except urllib.error.URLError as e:
        raise Stop(f"could not reach Vercel: {e.reason}") from None


def vercel_ids(values: dict[str, str], project: str, repo_root: Path) -> None:
    for key in ("VERCEL_ORG_ID", "VERCEL_PROJECT_ID"):
        if not values.get(key) and os.environ.get(key):
            values[key] = os.environ[key]
    linked = repo_root / ".vercel" / "project.json"
    if not values.get("VERCEL_ORG_ID") and linked.exists():
        values["VERCEL_ORG_ID"] = json.loads(linked.read_text()).get("orgId", "")
    if not values.get("VERCEL_ORG_ID"):
        raise Stop("set VERCEL_ORG_ID in the shell, or run `vercel link` at the repository root")
    if values.get("VERCEL_PROJECT_ID"):
        return
    query = urllib.parse.urlencode({"teamId": values["VERCEL_ORG_ID"]})
    url = f"https://api.vercel.com/v9/projects/{urllib.parse.quote(project)}?{query}"
    values["VERCEL_PROJECT_ID"] = get_json(url, values["VERCEL_TOKEN"]).get("id", "")
    if not values["VERCEL_PROJECT_ID"]:
        raise Stop(f"Vercel returned no id for project {project}")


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
    region = values.get("VERCEL_REGION", "")
    if region and not re.fullmatch(r"[a-z]{3}[0-9]", region):
        raise Stop(f"VERCEL_REGION in .env.{name} must be a Vercel region such as sin1 or hnd1")

    project = values.get("VERCEL_PROJECT_NAME") or ENVIRONMENTS[name]
    vercel_ids(values, project, backend.parent)
    ids = {k: values[k] for k in ("VERCEL_ORG_ID", "VERCEL_PROJECT_ID")}
    run = Runner(list(values.values()), backend.parent, ids)
    auth = ["--token", values["VERCEL_TOKEN"]]

    on_vercel = [k for k, v in values.items() if v and not k.startswith(LOCAL_ONLY)]
    for key in on_vercel:
        kind = "--sensitive" if any(s in key for s in SENSITIVE) else "--no-sensitive"
        run(
            ["vercel", "env", "add", key, "--environment", "production"]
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
    region = values.get("VERCEL_REGION", "")
    if region:
        run(["gh", "variable", "set", "VERCEL_REGION", "--env", name, "--repo", repo], stdin=region)
        report.append(f"GitHub {repo}, environment {name}: the backend runs in {region}")
    else:
        run(
            ["gh", "variable", "delete", "VERCEL_REGION", "--env", name, "--repo", repo],
            ok_to_fail=True,
        )
        report.append(
            f"GitHub {repo}, environment {name}: the backend runs in vercel.json's region"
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
