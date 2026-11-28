import sys
from pathlib import Path

import pgserver

BACKEND = Path(__file__).resolve().parent.parent
PGDATA = BACKEND / ".data" / "pg"


def start(database: str = "openworship"):
    PGDATA.mkdir(parents=True, exist_ok=True)
    server = pgserver.get_server(PGDATA, cleanup_mode="stop")
    exists = server.psql(f"select 1 from pg_database where datname = '{database}';")
    if "1 row" not in exists:
        server.psql(f"create database {database};")
    return server


def url(database: str = "openworship") -> str:
    return f"postgresql+psycopg://postgres@/{database}?host={PGDATA}"


if __name__ == "__main__":
    start(sys.argv[1] if len(sys.argv) > 1 else "openworship")
    print(url())
