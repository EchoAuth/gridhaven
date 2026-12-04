import argparse
import getpass
import sys
from collections.abc import Sequence
from pathlib import Path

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


def catalog_lint(paths: Sequence[str]) -> int:
    """Validate built-in and family catalog files; print `file: error` lines."""
    import yaml
    from pydantic import ValidationError

    from gridhaven.catalog import loader

    if paths:
        files = [Path(p) for p in paths]
    else:
        files = sorted(loader.BUILTIN_DIR.glob("*.yaml")) + sorted(loader.FAMILY_DIR.glob("*.yaml"))
    errors = 0
    count = 0
    seen: dict[str, Path] = {}
    for path in files:
        try:
            parent = path.resolve().parent
            if parent == loader.BUILTIN_DIR.resolve():
                is_family = False
            elif parent == loader.FAMILY_DIR.resolve():
                is_family = True
            else:
                data = yaml.safe_load(path.read_text())
                is_family = isinstance(data, dict) and "models" in data
            models = (
                loader.parse_family_file(path) if is_family else [loader.parse_builtin_file(path)]
            )
        except (OSError, ValueError, ValidationError, yaml.YAMLError) as exc:
            print(f"{path}: {' '.join(str(exc).split())}")
            errors += 1
            continue
        for model in models:
            if model.slug in seen:
                print(f"{path}: duplicate slug {model.slug!r} (also in {seen[model.slug]})")
                errors += 1
            seen[model.slug] = path
            count += 1
    if errors:
        return 1
    print(f"{count} models OK")
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="gridhaven")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("migrate", help="Apply database migrations up to head")
    sub.add_parser("seed-demo", help="Migrate, then fill an empty database with a demo canvas")
    reset = sub.add_parser("reset-admin", help="Set a new admin password (or create the admin)")
    reset.add_argument("--username", help="Rename the admin, or name a new one")
    reset.add_argument("--password-stdin", action="store_true", help="Read the password from stdin")
    reset.add_argument("--revoke-tokens", action="store_true", help="Revoke all API tokens")
    lint = sub.add_parser("catalog-lint", help="Validate built-in and family model files")
    lint.add_argument("paths", nargs="*", help="Files to check (default: the whole catalog)")
    args = parser.parse_args(argv)

    if args.command == "catalog-lint":
        return catalog_lint(args.paths)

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
