"""SQLite connection manager with foreign key enforcement and safe error handling."""

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from flask import current_app, has_app_context

from backend.config import Config
from backend.utils.errors import DatabaseError


def resolve_database_path(db_path: str | Path | None = None) -> str:
    """Resolve the target SQLite database path from argument, Flask config, or Config."""
    if db_path is not None:
        return str(db_path)
    if has_app_context():
        configured = current_app.config.get("DATABASE_PATH")
        if configured:
            return str(configured)
    return str(Config.DATABASE_PATH)


def get_connection(db_path: str | Path | None = None) -> sqlite3.Connection:
    """Open a configured SQLite connection with foreign keys enabled."""
    target_path = resolve_database_path(db_path)

    try:
        if target_path != ":memory:":
            Path(target_path).parent.mkdir(parents=True, exist_ok=True)

        conn = sqlite3.connect(target_path, timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        if target_path != ":memory:":
            conn.execute("PRAGMA journal_mode = WAL;")
        return conn
    except (sqlite3.Error, OSError) as exc:
        raise DatabaseError("Unable to connect to the SQLite database.") from exc


@contextmanager
def db_session(db_path: str | Path | None = None) -> Iterator[sqlite3.Connection]:
    """
    Provide a transactional SQLite connection context that commits on success,
    rolls back on error, and wraps sqlite3 exceptions safely.
    """
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except DatabaseError:
        conn.rollback()
        raise
    except sqlite3.Error as exc:
        conn.rollback()
        raise DatabaseError("Database operation failed.") from exc
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
