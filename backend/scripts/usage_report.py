import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

from dotenv import dotenv_values
from sqlalchemy import Connection, text

BACKEND = Path(__file__).resolve().parent.parent
TARGETS = ("local", "dev", "production")
SLOWEST = 20
ROWS = 50

PERSON = "coalesce(nullif(u.email, ''), l.user_id::text)"

SECTIONS: list[tuple[str, str, Sequence[str]]] = [
    (
        "Calls per day",
        """
        select to_char(date_trunc('day', l.at), 'YYYY-MM-DD'), count(*),
               count(*) filter (where outcome = 'ok'),
               count(*) filter (where outcome = 'refused'),
               count(*) filter (where outcome = 'error'),
               count(distinct l.user_id)
        from usage_lines l where l.at > now() - make_interval(days => :days)
        group by 1 order by 1
        """,
        ("day", "calls", "ok", "refused", "errors", "people"),
    ),
    (
        "Calls per person, with their busiest minute, hour and day (refusals not counted)",
        f"""
        with recent as (
            select * from usage_lines where at > now() - make_interval(days => :days)
        ),
        counted as (select user_id, at from recent where outcome <> 'refused'),
        peaks as (
            select user_id, max(n) filter (where span = 'minute') per_minute,
                   max(n) filter (where span = 'hour') per_hour,
                   max(n) filter (where span = 'day') per_day
            from (
                select user_id, span, count(*) n
                from counted, unnest(array['minute', 'hour', 'day']) span
                group by user_id, span, date_trunc(span, at)
            ) x
            group by user_id
        )
        select {PERSON}, count(*),
               count(*) filter (where outcome = 'ok'),
               count(*) filter (where outcome = 'refused'),
               count(*) filter (where outcome = 'error'),
               p.per_minute, p.per_hour, p.per_day,
               count(distinct l.key_id), count(distinct l.workspace_id),
               round(avg(l.ms)), max(l.ms)
        from recent l left join users u on u.id = l.user_id
        left join peaks p on p.user_id = l.user_id
        group by 1, p.per_minute, p.per_hour, p.per_day order by 2 desc limit {ROWS}
        """,
        (
            "person",
            "calls",
            "ok",
            "refused",
            "errors",
            "busiest min",
            "busiest hour",
            "busiest day",
            "keys",
            "workspaces",
            "avg ms",
            "max ms",
        ),
    ),
    (
        "Calls per tool",
        f"""
        select l.kind, l.name, count(*),
               count(*) filter (where outcome = 'refused'),
               count(*) filter (where outcome = 'error'),
               round(avg(l.ms)),
               percentile_disc(0.95) within group (order by l.ms),
               max(l.ms), round(avg(l.size)), max(l.size)
        from usage_lines l where l.at > now() - make_interval(days => :days)
        group by 1, 2 order by 3 desc limit {ROWS}
        """,
        (
            "kind",
            "tool",
            "calls",
            "refused",
            "errors",
            "avg ms",
            "p95 ms",
            "max ms",
            "avg size",
            "max size",
        ),
    ),
    (
        "Refusals",
        f"""
        select {PERSON}, l.kind, count(*),
               to_char(min(l.at), 'YYYY-MM-DD HH24:MI'), to_char(max(l.at), 'YYYY-MM-DD HH24:MI')
        from usage_lines l left join users u on u.id = l.user_id
        where l.outcome = 'refused' and l.at > now() - make_interval(days => :days)
        group by 1, 2 order by 3 desc limit {ROWS}
        """,
        ("person", "kind", "refusals", "first", "last"),
    ),
    (
        "Errors",
        f"""
        select coalesce(l.error_kind, ''), coalesce(l.error_message, ''),
               coalesce(l.error_field, ''), count(*), count(distinct l.user_id),
               string_agg(distinct l.name, ', '), to_char(max(l.at), 'YYYY-MM-DD HH24:MI')
        from usage_lines l
        where l.outcome = 'error' and l.at > now() - make_interval(days => :days)
        group by 1, 2, 3 order by 4 desc limit {ROWS}
        """,
        ("kind", "message", "field", "count", "people", "tools", "last"),
    ),
    (
        "Slowest calls",
        f"""
        select to_char(l.at, 'YYYY-MM-DD HH24:MI:SS'), {PERSON}, l.kind, l.name, l.outcome,
               l.ms, l.size
        from usage_lines l left join users u on u.id = l.user_id
        where l.at > now() - make_interval(days => :days)
        order by l.ms desc limit {SLOWEST}
        """,
        ("at", "person", "kind", "tool", "outcome", "ms", "size"),
    ),
]


def table(headers: Sequence[str], rows: Sequence[Sequence[object]]) -> str:
    if not rows:
        return "  (none)"
    cells = [list(headers)] + [["" if v is None else str(v) for v in row] for row in rows]
    widths = [max(len(r[i]) for r in cells) for i in range(len(headers))]
    lines = ["  " + "  ".join(c.ljust(w) for c, w in zip(r, widths, strict=True)) for r in cells]
    lines.insert(1, "  " + "  ".join("-" * w for w in widths))
    return "\n".join(line.rstrip() for line in lines)


def report(conn: Connection, days: int) -> str:
    conn.execute(text("set transaction read only"))
    conn.execute(text("set local time zone 'UTC'"))
    parts = [
        f"Usage over the last {days} day{'' if days == 1 else 's'}. "
        f"Times are UTC. Long lists show the top {ROWS}."
    ]
    for title, sql, headers in SECTIONS:
        rows = conn.execute(text(sql), {"days": days}).all()
        parts.append(f"\n{title}\n{table(headers, rows)}")
    return "\n".join(parts) + "\n"


def database_url(target: str) -> str:
    if target == "local":
        import dev_db

        dev_db.start()
        return dev_db.url()
    path = BACKEND / f".env.{target}"
    if not path.exists():
        sys.exit(f"{path.name} is missing")
    url = dotenv_values(path).get("OW_DATABASE_URL")
    if not url:
        sys.exit(f"{path.name} has no OW_DATABASE_URL")
    return url


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Print the usage log as plain text.")
    parser.add_argument("target", nargs="?", default="local", choices=TARGETS)
    parser.add_argument("--days", type=int, default=7)
    args = parser.parse_args(argv)
    if args.days < 1:
        parser.error("--days must be at least 1")
    sys.path.insert(0, str(BACKEND))
    from app.db import make_engine

    engine = make_engine(database_url(args.target))
    try:
        with engine.connect() as conn:
            if conn.scalar(text("select to_regclass('usage_lines')")) is None:
                sys.exit("This database has no usage log yet: run its migrations first.")
            conn.rollback()
            sys.stdout.write(report(conn, args.days))
            conn.rollback()
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
