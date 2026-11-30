import argparse
import getpass
import sys
from collections.abc import Sequence

from sqlalchemy import select, update

from gridhaven.auth import hash_password
from gridhaven.config import get_settings
from gridhaven.db import SessionLocal, get_engine
from gridhaven.migrate import upgrade_to_head
from gridhaven.models import ApiToken, User
from gridhaven.seed import seed_demo

MIN_PASSWORD = 10


class CliError(Exception):
    pass


def _read_password(from_stdin: bool) -> str:
    if from_stdin:
        return sys.stdin.readline().rstrip("\r\n")
    first = getpass.getpass("New password: ")
    if getpass.getpass("Repeat password: ") != first:
        raise CliError("Passwords do not match.")
    return first


def reset_admin(url: str, args: argparse.Namespace) -> str:
    password = _read_password(args.password_stdin)
    if len(password) < MIN_PASSWORD:
        raise CliError(f"Password must be at least {MIN_PASSWORD} characters.")
    with SessionLocal(bind=get_engine(url)) as session:
        user = session.scalar(select(User).order_by(User.id).limit(1))
        if user is None:
            if not args.username:
                raise CliError("No admin exists yet; pass --username to create one.")
            user = User(username=args.username, password_hash=hash_password(password))
            session.add(user)
        else:
            user.password_hash = hash_password(password)
            if args.username:
                user.username = args.username
        if args.revoke_tokens:
            session.execute(update(ApiToken).values(revoked=True))
        session.commit()
        return user.username


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="gridhaven")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("migrate", help="Apply database migrations up to head")
    sub.add_parser("seed-demo", help="Migrate, then fill an empty database with a demo canvas")
    reset = sub.add_parser("reset-admin", help="Set a new admin password (or create the admin)")
    reset.add_argument("--username", help="Rename the admin, or name a new one")
    reset.add_argument("--password-stdin", action="store_true", help="Read the password from stdin")
    reset.add_argument("--revoke-tokens", action="store_true", help="Revoke all API tokens")
    args = parser.parse_args(argv)

    url = get_settings().db_url
    upgrade_to_head(url)
    if args.command == "reset-admin":
        try:
            name = reset_admin(url, args)
        except CliError as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 1
        print(f"Admin password reset for {name}.")
    elif args.command == "seed-demo":
        with SessionLocal(bind=get_engine(url)) as session:
            created = seed_demo(session)
        print("Seeded demo canvas." if created else "Canvas already exists; nothing seeded.")
    else:
        print("Database is up to date.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
