import argparse
from collections.abc import Sequence

from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.migrate import upgrade_to_head
from gridhaven.seed import seed_demo


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="gridhaven")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("migrate", help="Apply database migrations up to head")
    sub.add_parser("seed-demo", help="Migrate, then fill an empty database with a demo canvas")
    args = parser.parse_args(argv)

    url = get_settings().db_url
    upgrade_to_head(url)
    if args.command == "seed-demo":
        with SessionLocal(bind=get_engine(url)) as session:
            created = seed_demo(session)
        print("Seeded demo canvas." if created else "Canvas already exists; nothing seeded.")
    else:
        print("Database is up to date.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
