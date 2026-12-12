"""Interactive, host-operator-only pilot commands. Never exposed over HTTP."""

import argparse
import re
import sys
from datetime import UTC, datetime, timedelta
from getpass import getpass

from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.passwords import hash_password
from app.db.database import make_engine
from app.db.models import AuditLog, AuthSession, User


def check_partition(db: Session) -> None:
    if db.scalar(
        text("""SELECT EXISTS (SELECT FROM users WHERE is_demo)
        OR EXISTS (SELECT FROM pharmacies WHERE is_demo)
        OR EXISTS (SELECT FROM medicine_catalog WHERE is_demo)""")
    ):
        raise ValueError("Demo records found. Select a separate pilot database.")


def create_account(db: Session, email: str, password: str, *, admin: bool) -> None:
    email = email.strip().lower()
    if len(email) > 320 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise ValueError("Enter a valid account email.")
    if not 16 <= len(password) <= 256:
        raise ValueError("Use a unique password of 16 to 256 characters.")
    db.execute(text("SELECT pg_advisory_xact_lock(14012026)"))
    check_partition(db)
    if admin and db.scalar(select(User.id).where(User.is_admin).limit(1)):
        raise ValueError("An administrator already exists.")
    if db.scalar(select(User.id).where(User.email == email)):
        raise ValueError("Account already exists.")
    user = User(email=email, is_admin=admin, is_demo=False, password_hash=hash_password(password))
    db.add(user)
    db.flush()
    db.add(
        AuditLog(
            resource_id=user.id,
            resource_type="users",
            action="operator.bootstrap_admin" if admin else "operator.create_staff",
        )
    )


def prune_sessions(db: Session, days: int, apply: bool) -> int:
    cutoff = datetime.now(UTC) - timedelta(days=days)
    old = func.least(AuthSession.revoked_at, AuthSession.expires_at) < cutoff
    if not apply:
        return int(db.scalar(select(func.count()).select_from(AuthSession).where(old)) or 0)
    ids = select(AuthSession.id).where(old).order_by(AuthSession.expires_at).limit(5000)
    return len(
        db.scalars(
            delete(AuthSession).where(AuthSession.id.in_(ids)).returning(AuthSession.id)
        ).all()
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("check-partition", "bootstrap-admin", "create-staff"):
        commands.add_parser(name)
    commands.add_parser("prune-sessions").add_argument("--apply", action="store_true")
    args = parser.parse_args()
    config = Settings()
    url = config.database_url
    if config.app_env != "production" or url is None:
        parser.error("This command requires the pilot configuration.")
    engine = make_engine(url)
    try:
        with Session(engine) as db, db.begin():
            if args.command == "check-partition":
                check_partition(db)
            elif args.command == "prune-sessions":
                count = prune_sessions(db, config.session_retention_days, args.apply)
                print(f"{count} {'removed' if args.apply else 'eligible'}")
            else:
                if not sys.stdin.isatty():
                    parser.error("Open an interactive operator terminal.")
                email = input("Account email: ")
                password = getpass("Password: ")
                if password != getpass("Confirm password: "):
                    raise ValueError("Passwords differ.")
                create_account(db, email, password, admin=args.command == "bootstrap-admin")
    except ValueError as exc:
        parser.exit(1, f"{exc}\n")
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
