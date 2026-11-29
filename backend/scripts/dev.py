import os
import signal
import subprocess
import sys
from pathlib import Path

import dev_db
import migrate

ROOT = Path(__file__).resolve().parents[2]


def main() -> None:
    if "--supabase" in sys.argv:
        sys.path.insert(0, str(ROOT / "backend"))
        from app.settings import get_settings

        migrate.upgrade(get_settings().database_url)
    else:
        dev_db.start()
        os.environ["OW_MODE"] = "local"
        os.environ["OW_DATABASE_URL"] = dev_db.url()
        os.environ["OW_PUBLIC_ORIGIN"] = "http://localhost:5173"
        migrate.upgrade(os.environ["OW_DATABASE_URL"])
    procs = [
        subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "app.main:app", "--reload", "--port", "8000"],
            cwd=ROOT / "backend",
        )
    ]
    if "--backend-only" not in sys.argv and (ROOT / "frontend" / "package.json").exists():
        procs.append(subprocess.Popen(["npm", "run", "dev"], cwd=ROOT / "frontend"))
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
