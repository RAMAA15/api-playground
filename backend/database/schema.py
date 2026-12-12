"""SQLite schema definition and idempotent initialization for API Playground."""

from pathlib import Path

from backend.database.connection import db_session

SCHEMA_STATEMENTS: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS request_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        method TEXT NOT NULL CHECK (method IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE')),
        url TEXT NOT NULL,
        query_params_json TEXT NOT NULL DEFAULT '[]',
        headers_json TEXT NOT NULL DEFAULT '[]',
        body_type TEXT NOT NULL DEFAULT 'none' CHECK (body_type IN ('none', 'json', 'raw')),
        body_content TEXT NOT NULL DEFAULT '',
        auth_type TEXT NOT NULL DEFAULT 'none' CHECK (auth_type IN ('none', 'bearer', 'basic', 'api-key')),
        response_status INTEGER,
        response_status_text TEXT NOT NULL DEFAULT '',
        response_time_ms INTEGER,
        response_size_bytes INTEGER,
        response_headers_json TEXT NOT NULL DEFAULT '{}',
        response_body TEXT NOT NULL DEFAULT '',
        error_code TEXT,
        error_message TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_request_history_created_at
    ON request_history (created_at DESC);
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_request_history_method_created
    ON request_history (method, created_at DESC);
    """,
    """
    CREATE TABLE IF NOT EXISTS collections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_collections_name
    ON collections (name);
    """,
    """
    CREATE TABLE IF NOT EXISTS saved_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        collection_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        method TEXT NOT NULL CHECK (method IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE')),
        url TEXT NOT NULL,
        query_params_json TEXT NOT NULL DEFAULT '[]',
        headers_json TEXT NOT NULL DEFAULT '[]',
        body_type TEXT NOT NULL DEFAULT 'none' CHECK (body_type IN ('none', 'json', 'raw')),
        body_content TEXT NOT NULL DEFAULT '',
        auth_type TEXT NOT NULL DEFAULT 'none' CHECK (auth_type IN ('none', 'bearer', 'basic', 'api-key')),
        timeout_seconds INTEGER NOT NULL DEFAULT 30 CHECK (timeout_seconds BETWEEN 1 AND 120),
        follow_redirects INTEGER NOT NULL DEFAULT 1 CHECK (follow_redirects IN (0, 1)),
        ssl_verification INTEGER NOT NULL DEFAULT 1 CHECK (ssl_verification IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        FOREIGN KEY (collection_id) REFERENCES collections (id) ON DELETE CASCADE
    );
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_saved_requests_collection_id
    ON saved_requests (collection_id);
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_saved_requests_updated_at
    ON saved_requests (updated_at DESC);
    """,
    """
    CREATE TABLE IF NOT EXISTS environments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        variables_json TEXT NOT NULL DEFAULT '[]',
        is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_environments_is_active
    ON environments (is_active);
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_environments_name
    ON environments (name);
    """,
)


def init_db(db_path: str | Path | None = None) -> None:
    """Create all SQLite tables and indexes idempotently."""
    with db_session(db_path) as conn:
        for statement in SCHEMA_STATEMENTS:
            conn.execute(statement)
