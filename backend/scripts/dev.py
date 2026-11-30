import os
import signal
import subprocess
import sys
from pathlib import Path

import dev_db
import migrate

ROOT = Path(__file__).resolve().parents[2]
API_PORT = os.environ.get("OW_DEV_API_PORT", "8000")
WEB_PORT = os.environ.get("OW_DEV_WEB_PORT", "5173")


def main() -> None:
    dev_db.start()
    os.environ["OW_MODE"] = "local"
    os.environ["OW_DATABASE_URL"] = dev_db.url()
    os.environ["OW_PUBLIC_ORIGIN"] = f"http://localhost:{WEB_PORT}"
    migrate.upgrade(os.environ["OW_DATABASE_URL"])
    procs = [
        subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "app.main:app", "--reload", "--port", API_PORT],
            cwd=ROOT / "backend",
        )
    ]
    if "--backend-only" not in sys.argv and (ROOT / "frontend" / "package.json").exists():
        procs.append(
            subprocess.Popen(
                ["npm", "run", "dev", "--", "--port", WEB_PORT, "--strictPort"],
                cwd=ROOT / "frontend",
                env={**os.environ, "OW_DEV_API_PORT": API_PORT},
            )
        )
    try:
        for p in procs:
            p.wait()
    except KeyboardInterrupt:
        for p in procs:
            p.send_signal(signal.SIGINT)
        for p in procs:
            p.wait()


if __name__ == "__main__":
    main()
