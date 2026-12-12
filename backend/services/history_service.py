"""Service layer for redacting, saving, querying, and deleting request history."""

import math
from pathlib import Path
from typing import Mapping
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from backend.database.history_repository import (
    create_history_entry,
    delete_history_entry,
    get_history_entry_by_id,
    list_history_entries,
)
from backend.utils.errors import ApiPlaygroundError, RequestValidationError
from backend.utils.security import SENSITIVE_HEADERS
from backend.utils.validators import NormalizedExecutionRequest, SUPPORTED_METHODS

REDACTED_PLACEHOLDER = "[REDACTED]"
MAX_STORED_RESPONSE_BODY_CHARS = 262144
MAX_SEARCH_LENGTH = 200
MAX_PAGE_LIMIT = 100
DEFAULT_PAGE_LIMIT = 20

SENSITIVE_HEADER_NAMES = SENSITIVE_HEADERS | frozenset(
    {
        "set-cookie",
        "api-key",
        "x-api-token",
        "x-auth-token",
    }
)

SENSITIVE_PARAM_NAMES = frozenset(
    {
        "api_key",
        "apikey",
        "access_token",
        "token",
        "secret",
        "password",
        "auth",
    }
)


def _is_sensitive_header(header_name: str, extra_secret_names: frozenset[str]) -> bool:
    """Return True if a header name may carry credentials or session tokens."""
    lowered = header_name.strip().lower()
    if lowered in SENSITIVE_HEADER_NAMES or lowered in extra_secret_names:
        return True
    return "api-key" in lowered or "apikey" in lowered


def _is_sensitive_param(param_name: str, extra_secret_names: frozenset[str]) -> bool:
    """Return True if a query parameter name may carry a secret or API key."""
    lowered = param_name.strip().lower()
    return lowered in SENSITIVE_PARAM_NAMES or lowered in extra_secret_names


def sanitize_headers_for_storage(
    headers: list[tuple[str, str]],
    extra_secret_names: frozenset[str] = frozenset(),
) -> list[dict]:
    """Convert request headers into storage dicts with sensitive values redacted."""
    sanitized: list[dict] = []
    for key, value in headers:
        is_secret = _is_sensitive_header(key, extra_secret_names)
        sanitized.append(
            {
                "key": key,
                "value": REDACTED_PLACEHOLDER if is_secret else value,
                "enabled": True,
            }
        )
    return sanitized


def sanitize_response_headers_for_storage(
    headers: Mapping[str, str] | None,
) -> dict[str, str]:
    """Redact sensitive response headers (e.g., Set-Cookie) before storage."""
    if not isinstance(headers, Mapping):
        return {}
    sanitized: dict[str, str] = {}
    for key, value in headers.items():
        key_str = str(key)
        is_secret = _is_sensitive_header(key_str, frozenset())
        sanitized[key_str] = REDACTED_PLACEHOLDER if is_secret else str(value)
    return sanitized


def sanitize_params_for_storage(
    params: list[tuple[str, str]],
    extra_secret_names: frozenset[str] = frozenset(),
) -> list[dict]:
    """Convert query parameters into storage dicts with secret values redacted."""
    sanitized: list[dict] = []
    for key, value in params:
        is_secret = _is_sensitive_param(key, extra_secret_names)
        sanitized.append(
            {
                "key": key,
                "value": REDACTED_PLACEHOLDER if is_secret else value,
                "enabled": True,
            }
        )
    return sanitized


def sanitize_url_for_storage(
    raw_url: str,
    extra_secret_names: frozenset[str] = frozenset(),
) -> str:
    """Redact any sensitive query parameters embedded directly inside a URL."""
    try:
        parsed = urlsplit(raw_url)
    except ValueError:
        return raw_url

    if not parsed.query:
        return raw_url

    pairs = parse_qsl(parsed.query, keep_blank_values=True)
    redacted_pairs = [
        (k, REDACTED_PLACEHOLDER if _is_sensitive_param(k, extra_secret_names) else v)
        for k, v in pairs
    ]
    return urlunsplit(parsed._replace(query=urlencode(redacted_pairs, doseq=True)))


def _truncate_response_body(body_text: str) -> str:
    """Cap stored response text size safely."""
    if len(body_text) <= MAX_STORED_RESPONSE_BODY_CHARS:
        return body_text
    return body_text[:MAX_STORED_RESPONSE_BODY_CHARS]


def record_execution_history(
    req: NormalizedExecutionRequest,
    *,
    response_data: dict | None = None,
    error: ApiPlaygroundError | None = None,
    db_path: str | Path | None = None,
) -> dict:
    """Redact secrets and persist a completed or failed execution record to SQLite."""
    sanitized_url = sanitize_url_for_storage(req.url, req.secret_param_names)
    sanitized_params = sanitize_params_for_storage(req.params, req.secret_param_names)
    sanitized_headers = sanitize_headers_for_storage(
        req.headers, req.secret_header_names
    )

    entry = {
        "method": req.method,
        "url": sanitized_url,
        "params": sanitized_params,
        "headers": sanitized_headers,
        "body_type": req.body_type,
        "body_content": req.body_content,
        "auth_type": req.auth_type,
        "response_status": None,
        "response_status_text": "",
        "response_time_ms": None,
        "response_size_bytes": None,
        "response_headers": {},
        "response_body": "",
        "error_code": None,
        "error_message": None,
    }

    if response_data is not None:
        entry["response_status"] = response_data.get("status")
        entry["response_status_text"] = str(response_data.get("statusText") or "")
        entry["response_time_ms"] = response_data.get("responseTimeMs")
        entry["response_size_bytes"] = response_data.get("responseSizeBytes")
        entry["response_headers"] = sanitize_response_headers_for_storage(
            response_data.get("headers")
        )
        raw_body = response_data.get("body")
        entry["response_body"] = _truncate_response_body(
            raw_body if isinstance(raw_body, str) else ""
        )
    elif error is not None:
        entry["error_code"] = error.error_code
        entry["error_message"] = error.message

    return create_history_entry(entry, db_path=db_path)


def parse_history_id(raw_id: object) -> int:
    """Validate that a history route ID is a positive integer."""
    if isinstance(raw_id, bool):
        raise RequestValidationError("History ID must be a positive integer.")
    if isinstance(raw_id, int):
        parsed = raw_id
    elif isinstance(raw_id, str) and raw_id.strip().isdigit():
        parsed = int(raw_id.strip())
    else:
        raise RequestValidationError("History ID must be a positive integer.")

    if parsed <= 0:
        raise RequestValidationError("History ID must be a positive integer.")
    return parsed


def _parse_positive_int_param(
    raw_value: str | None,
    *,
    default: int,
    min_value: int,
    max_value: int | None,
    param_name: str,
) -> int:
    """Parse and validate a positive integer query parameter."""
    if raw_value is None or not raw_value.strip():
        return default
    cleaned = raw_value.strip()
    if not cleaned.isdigit():
        raise RequestValidationError(
            f"Query parameter '{param_name}' must be a positive integer."
        )
    parsed = int(cleaned)
    if parsed < min_value or (max_value is not None and parsed > max_value):
        upper_bound = str(max_value) if max_value is not None else "infinity"
        raise RequestValidationError(
            f"Query parameter '{param_name}' must be between {min_value} and {upper_bound}."
        )
    return parsed


def validate_history_query_params(args: Mapping[str, str]) -> dict:
    """Validate pagination and filter query parameters for GET /api/history."""
    page = _parse_positive_int_param(
        args.get("page"),
        default=1,
        min_value=1,
        max_value=None,
        param_name="page",
    )
    limit = _parse_positive_int_param(
        args.get("limit"),
        default=DEFAULT_PAGE_LIMIT,
        min_value=1,
        max_value=MAX_PAGE_LIMIT,
        param_name="limit",
    )

    raw_method = args.get("method")
    method: str | None = None
    if raw_method is not None and raw_method.strip():
        normalized_method = raw_method.strip().upper()
        if normalized_method not in SUPPORTED_METHODS:
            raise RequestValidationError(
                "Invalid method filter. Allowed methods: GET, POST, PUT, PATCH, DELETE."
            )
        method = normalized_method

    raw_status = args.get("status")
    status: int | None = None
    if raw_status is not None and raw_status.strip():
        status = _parse_positive_int_param(
            raw_status,
            default=200,
            min_value=100,
            max_value=599,
            param_name="status",
        )

    raw_search = args.get("search")
    search: str | None = None
    if raw_search is not None and raw_search.strip():
        cleaned_search = raw_search.strip()
        if len(cleaned_search) > MAX_SEARCH_LENGTH:
            raise RequestValidationError(
                f"Search query must not exceed {MAX_SEARCH_LENGTH} characters."
            )
        search = cleaned_search

    return {
        "page": page,
        "limit": limit,
        "offset": (page - 1) * limit,
        "method": method,
        "status": status,
        "search": search,
    }


def get_history_page(
    args: Mapping[str, str], db_path: str | Path | None = None
) -> dict:
    """Return a validated, paginated list of request history items."""
    query = validate_history_query_params(args)
    items, total = list_history_entries(
        limit=query["limit"],
        offset=query["offset"],
        method=query["method"],
        status=query["status"],
        search=query["search"],
        db_path=db_path,
    )
    total_pages = math.ceil(total / query["limit"]) if total > 0 else 0

    return {
        "items": items,
        "pagination": {
            "page": query["page"],
            "limit": query["limit"],
            "total": total,
            "totalPages": total_pages,
        },
    }


def get_history_detail(raw_id: object, db_path: str | Path | None = None) -> dict:
    """Return a single request history record or raise 404."""
    history_id = parse_history_id(raw_id)
    entry = get_history_entry_by_id(history_id, db_path=db_path)
    if entry is None:
        raise ApiPlaygroundError(
            "History entry not found.",
            status_code=404,
            error_code="HISTORY_NOT_FOUND",
        )
    return entry


def remove_history_entry(raw_id: object, db_path: str | Path | None = None) -> dict:
    """Delete a single request history record or raise 404."""
    history_id = parse_history_id(raw_id)
    deleted = delete_history_entry(history_id, db_path=db_path)
    if not deleted:
        raise ApiPlaygroundError(
            "History entry not found.",
            status_code=404,
            error_code="HISTORY_NOT_FOUND",
        )
    return {"deleted": True, "id": history_id}
