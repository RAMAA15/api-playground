"""Parameterized SQLite repository for request_history persistence."""

import json
import sqlite3
from pathlib import Path

from backend.database.connection import db_session


def _row_to_history_dict(row: sqlite3.Row) -> dict:
    """Convert a sqlite3.Row from request_history into a structured API dictionary."""
    try:
        query_params = json.loads(row["query_params_json"] or "[]")
    except json.JSONDecodeError:
        query_params = []

    try:
        headers = json.loads(row["headers_json"] or "[]")
    except json.JSONDecodeError:
        headers = []

    try:
        response_headers = json.loads(row["response_headers_json"] or "{}")
    except json.JSONDecodeError:
        response_headers = {}

    return {
        "id": row["id"],
        "method": row["method"],
        "url": row["url"],
        "params": query_params,
        "headers": headers,
        "body": {
            "type": row["body_type"],
            "content": row["body_content"],
        },
        "authType": row["auth_type"],
        "responseStatus": row["response_status"],
        "responseStatusText": row["response_status_text"],
        "responseTimeMs": row["response_time_ms"],
        "responseSizeBytes": row["response_size_bytes"],
        "responseHeaders": response_headers,
        "responseBody": row["response_body"],
        "errorCode": row["error_code"],
        "errorMessage": row["error_message"],
        "createdAt": row["created_at"],
    }


def create_history_entry(entry: dict, db_path: str | Path | None = None) -> dict:
    """Insert a new sanitized request_history record and return the stored row."""
    sql = """
        INSERT INTO request_history (
            method,
            url,
            query_params_json,
            headers_json,
            body_type,
            body_content,
            auth_type,
            response_status,
            response_status_text,
            response_time_ms,
            response_size_bytes,
            response_headers_json,
            response_body,
            error_code,
            error_message
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
    """
    params = (
        entry["method"],
        entry["url"],
        json.dumps(entry.get("params", [])),
        json.dumps(entry.get("headers", [])),
        entry.get("body_type", "none"),
        entry.get("body_content", ""),
        entry.get("auth_type", "none"),
        entry.get("response_status"),
        entry.get("response_status_text", ""),
        entry.get("response_time_ms"),
        entry.get("response_size_bytes"),
        json.dumps(entry.get("response_headers", {})),
        entry.get("response_body", ""),
        entry.get("error_code"),
        entry.get("error_message"),
    )

    with db_session(db_path) as conn:
        cursor = conn.execute(sql, params)
        inserted_id = cursor.lastrowid
        row = conn.execute(
            "SELECT * FROM request_history WHERE id = ?;",
            (inserted_id,),
        ).fetchone()
        return _row_to_history_dict(row)


def list_history_entries(
    *,
    limit: int,
    offset: int,
    method: str | None = None,
    status: int | None = None,
    search: str | None = None,
    db_path: str | Path | None = None,
) -> tuple[list[dict], int]:
    """Return a paginated, filtered slice of request_history rows and total count."""
    conditions: list[str] = []
    filter_params: list[object] = []

    if method is not None:
        conditions.append("method = ?")
        filter_params.append(method)

    if status is not None:
        conditions.append("response_status = ?")
        filter_params.append(status)

    if search:
        escaped = (
            search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        )
        conditions.append("url LIKE ? ESCAPE '\\'")
        filter_params.append(f"%{escaped}%")

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    count_sql = f"SELECT COUNT(*) AS total FROM request_history {where_clause};"
    select_sql = (
        f"SELECT * FROM request_history {where_clause} "
        "ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?;"
    )

    with db_session(db_path) as conn:
        count_row = conn.execute(count_sql, tuple(filter_params)).fetchone()
        total = int(count_row["total"]) if count_row is not None else 0

        rows = conn.execute(
            select_sql,
            (*filter_params, limit, offset),
        ).fetchall()

        return [_row_to_history_dict(row) for row in rows], total


def get_history_entry_by_id(
    history_id: int, db_path: str | Path | None = None
) -> dict | None:
    """Fetch a single request_history entry by primary key, or None if missing."""
    with db_session(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM request_history WHERE id = ?;",
            (history_id,),
        ).fetchone()
        return _row_to_history_dict(row) if row is not None else None


def delete_history_entry(
    history_id: int, db_path: str | Path | None = None
) -> bool:
    """Delete a single request_history entry by primary key. Return True if deleted."""
    with db_session(db_path) as conn:
        cursor = conn.execute(
            "DELETE FROM request_history WHERE id = ?;",
            (history_id,),
        )
        return cursor.rowcount > 0
