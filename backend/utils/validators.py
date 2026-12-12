"""Input validation and normalization for API execution requests."""

import base64
import json
from dataclasses import dataclass

from backend.config import Config
from backend.utils.errors import RequestValidationError

SUPPORTED_METHODS = frozenset({"GET", "POST", "PUT", "PATCH", "DELETE"})
SUPPORTED_BODY_TYPES = frozenset({"none", "json", "raw"})
SUPPORTED_AUTH_TYPES = frozenset({"none", "bearer", "basic", "api-key"})
SUPPORTED_API_KEY_LOCATIONS = frozenset({"header", "query"})
RESTRICTED_HEADER_NAMES = frozenset({"host", "content-length", "connection"})


@dataclass(frozen=True)
class NormalizedExecutionRequest:
    """Validated, ready-to-execute HTTP request specification."""

    method: str
    url: str
    params: list[tuple[str, str]]
    headers: list[tuple[str, str]]
    body_bytes: bytes | None
    timeout_seconds: int
    follow_redirects: bool
    ssl_verification: bool
    secret_header_names: frozenset[str]
    body_type: str = "none"
    body_content: str = ""
    auth_type: str = "none"
    secret_param_names: frozenset[str] = frozenset()


def _has_header_injection_chars(value: str) -> bool:
    """Return True if value contains CR, LF, or NUL bytes."""
    return "\r" in value or "\n" in value or "\x00" in value


def _validate_kv_pairs(
    raw_items: object,
    field_name: str,
    *,
    block_restricted_headers: bool = False,
) -> list[tuple[str, str]]:
    """Validate and normalize headers or query params from list-of-dicts or dict."""
    if raw_items is None:
        return []

    pairs: list[tuple[str, str]] = []

    if isinstance(raw_items, dict):
        iterable = [
            {"key": k, "value": v, "enabled": True} for k, v in raw_items.items()
        ]
    elif isinstance(raw_items, list):
        iterable = raw_items
    else:
        raise RequestValidationError(f"'{field_name}' must be a list or object.")

    for item in iterable:
        if not isinstance(item, dict):
            raise RequestValidationError(
                f"Each entry in '{field_name}' must be an object."
            )
        if item.get("enabled") is False:
            continue

        raw_key = item.get("key", "")
        raw_value = item.get("value", "")
        if not isinstance(raw_key, str) or not isinstance(raw_value, str):
            raise RequestValidationError(
                f"Keys and values in '{field_name}' must be strings."
            )

        key = raw_key.strip()
        if not key:
            continue

        if _has_header_injection_chars(key) or _has_header_injection_chars(raw_value):
            raise RequestValidationError(
                f"Invalid control characters detected in '{field_name}'."
            )

        if block_restricted_headers and key.lower() in RESTRICTED_HEADER_NAMES:
            raise RequestValidationError(
                f"Header '{key}' cannot be overridden manually."
            )

        pairs.append((key, raw_value))

    return pairs


def _validate_body(
    raw_body: object,
    headers: list[tuple[str, str]],
    max_body_bytes: int,
) -> tuple[bytes | None, list[tuple[str, str]], str, str]:
    """Validate JSON or raw text request body and ensure appropriate Content-Type."""
    if raw_body is None:
        return None, headers, "none", ""

    if not isinstance(raw_body, dict):
        raise RequestValidationError("'body' must be an object.")

    body_type = raw_body.get("type", "none")
    if not isinstance(body_type, str) or body_type not in SUPPORTED_BODY_TYPES:
        raise RequestValidationError(
            "Unsupported body type. Allowed values: none, json, raw."
        )

    if body_type == "none":
        return None, headers, "none", ""

    content = raw_body.get("content", "")
    if not isinstance(content, str):
        raise RequestValidationError("Request body content must be a string.")

    encoded = content.encode("utf-8")
    if len(encoded) > max_body_bytes:
        raise RequestValidationError(
            f"Request body exceeds maximum size of {max_body_bytes} bytes."
        )

    updated_headers = list(headers)
    has_content_type = any(k.lower() == "content-type" for k, _ in updated_headers)

    if body_type == "json":
        if content.strip():
            try:
                json.loads(content)
            except json.JSONDecodeError as exc:
                raise RequestValidationError(
                    f"Invalid JSON request body: {exc.msg}."
                ) from exc
        if not has_content_type:
            updated_headers.append(("Content-Type", "application/json"))
        return encoded, updated_headers, "json", content

    if not has_content_type:
        updated_headers.append(("Content-Type", "text/plain; charset=utf-8"))
    return encoded, updated_headers, "raw", content


def _apply_auth(
    raw_auth: object,
    headers: list[tuple[str, str]],
    params: list[tuple[str, str]],
) -> tuple[
    list[tuple[str, str]],
    list[tuple[str, str]],
    frozenset[str],
    frozenset[str],
    str,
]:
    """Validate authentication config and inject auth headers or query params."""
    if raw_auth is None:
        return headers, params, frozenset(), frozenset(), "none"

    if not isinstance(raw_auth, dict):
        raise RequestValidationError("'auth' must be an object.")

    auth_type = raw_auth.get("type", "none")
    if not isinstance(auth_type, str) or auth_type not in SUPPORTED_AUTH_TYPES:
        raise RequestValidationError(
            "Unsupported auth type. Allowed values: none, bearer, basic, api-key."
        )

    if auth_type == "none":
        return headers, params, frozenset(), frozenset(), "none"

    updated_headers = [
        (k, v) for k, v in headers if k.lower() != "authorization"
    ] if auth_type in {"bearer", "basic"} else list(headers)
    updated_params = list(params)
    secret_headers: set[str] = set()
    secret_params: set[str] = set()

    if auth_type == "bearer":
        bearer_cfg = raw_auth.get("bearer")
        if not isinstance(bearer_cfg, dict):
            raise RequestValidationError("Bearer auth requires a 'bearer' object.")
        token = bearer_cfg.get("token", "")
        if not isinstance(token, str) or not token.strip():
            raise RequestValidationError("Bearer token is required.")
        if _has_header_injection_chars(token):
            raise RequestValidationError("Bearer token contains invalid characters.")
        updated_headers.append(("Authorization", f"Bearer {token.strip()}"))
        secret_headers.add("authorization")
        return (
            updated_headers,
            updated_params,
            frozenset(secret_headers),
            frozenset(),
            "bearer",
        )

    if auth_type == "basic":
        basic_cfg = raw_auth.get("basic")
        if not isinstance(basic_cfg, dict):
            raise RequestValidationError("Basic auth requires a 'basic' object.")
        username = basic_cfg.get("username", "")
        password = basic_cfg.get("password", "")
        if not isinstance(username, str) or not isinstance(password, str):
            raise RequestValidationError("Basic auth username and password must be strings.")
        if _has_header_injection_chars(username) or _has_header_injection_chars(password):
            raise RequestValidationError("Basic auth credentials contain invalid characters.")
        if not username and not password:
            raise RequestValidationError("Basic auth requires a username or password.")
        encoded_creds = base64.b64encode(
            f"{username}:{password}".encode("utf-8")
        ).decode("ascii")
        updated_headers.append(("Authorization", f"Basic {encoded_creds}"))
        secret_headers.add("authorization")
        return (
            updated_headers,
            updated_params,
            frozenset(secret_headers),
            frozenset(),
            "basic",
        )

    api_key_cfg = raw_auth.get("apiKey")
    if not isinstance(api_key_cfg, dict):
        raise RequestValidationError("API Key auth requires an 'apiKey' object.")
    key = api_key_cfg.get("key", "")
    value = api_key_cfg.get("value", "")
    add_to = api_key_cfg.get("addTo", "header")

    if not isinstance(key, str) or not key.strip():
        raise RequestValidationError("API Key name is required.")
    if not isinstance(value, str):
        raise RequestValidationError("API Key value must be a string.")
    if not isinstance(add_to, str) or add_to not in SUPPORTED_API_KEY_LOCATIONS:
        raise RequestValidationError("API Key location must be 'header' or 'query'.")
    if _has_header_injection_chars(key) or _has_header_injection_chars(value):
        raise RequestValidationError("API Key contains invalid characters.")

    clean_key = key.strip()
    if add_to == "header":
        if clean_key.lower() in RESTRICTED_HEADER_NAMES:
            raise RequestValidationError(
                f"Header '{clean_key}' cannot be used for API Key auth."
            )
        updated_headers = [
            (k, v) for k, v in updated_headers if k.lower() != clean_key.lower()
        ]
        updated_headers.append((clean_key, value))
        secret_headers.add(clean_key.lower())
    else:
        updated_params.append((clean_key, value))
        secret_params.add(clean_key.lower())

    return (
        updated_headers,
        updated_params,
        frozenset(secret_headers),
        frozenset(secret_params),
        "api-key",
    )


def _validate_settings(raw_settings: object) -> tuple[int, bool, bool]:
    """Validate timeout, redirect, and SSL settings."""
    if raw_settings is None:
        return Config.DEFAULT_TIMEOUT_SECONDS, True, True

    if not isinstance(raw_settings, dict):
        raise RequestValidationError("'settings' must be an object.")

    raw_timeout = raw_settings.get("timeoutSeconds", Config.DEFAULT_TIMEOUT_SECONDS)
    if isinstance(raw_timeout, bool) or not isinstance(raw_timeout, (int, float)):
        raise RequestValidationError("Timeout must be a number between 1 and 120 seconds.")
    if not float(raw_timeout).is_integer():
        raise RequestValidationError("Timeout must be a whole number between 1 and 120 seconds.")
    timeout_seconds = int(raw_timeout)
    if not Config.MIN_TIMEOUT_SECONDS <= timeout_seconds <= Config.MAX_TIMEOUT_SECONDS:
        raise RequestValidationError(
            f"Timeout must be between {Config.MIN_TIMEOUT_SECONDS} and {Config.MAX_TIMEOUT_SECONDS} seconds."
        )

    follow_redirects = raw_settings.get("followRedirects", True)
    ssl_verification = raw_settings.get("sslVerification", True)
    if not isinstance(follow_redirects, bool) or not isinstance(ssl_verification, bool):
        raise RequestValidationError(
            "'followRedirects' and 'sslVerification' must be booleans."
        )

    return timeout_seconds, follow_redirects, ssl_verification


def validate_execution_payload(
    payload: object,
    *,
    max_body_bytes: int = Config.MAX_REQUEST_BODY_BYTES,
) -> NormalizedExecutionRequest:
    """Validate the full POST /api/execute JSON payload into a normalized request."""
    if not isinstance(payload, dict):
        raise RequestValidationError("Request body must be a JSON object.")

    raw_method = payload.get("method", "GET")
    if not isinstance(raw_method, str) or not raw_method.strip():
        raise RequestValidationError("HTTP method is required.")
    method = raw_method.strip().upper()
    if method not in SUPPORTED_METHODS:
        raise RequestValidationError(
            "Unsupported HTTP method. Allowed methods: GET, POST, PUT, PATCH, DELETE."
        )

    raw_url = payload.get("url")
    if not isinstance(raw_url, str) or not raw_url.strip():
        raise RequestValidationError("Request URL is required.")

    params = _validate_kv_pairs(payload.get("params"), "params")
    headers = _validate_kv_pairs(
        payload.get("headers"), "headers", block_restricted_headers=True
    )
    body_bytes, headers, body_type, body_content = _validate_body(
        payload.get("body"), headers, max_body_bytes
    )
    headers, params, secret_headers, secret_params, auth_type = _apply_auth(
        payload.get("auth"), headers, params
    )
    timeout_seconds, follow_redirects, ssl_verification = _validate_settings(
        payload.get("settings")
    )

    return NormalizedExecutionRequest(
        method=method,
        url=raw_url.strip(),
        params=params,
        headers=headers,
        body_bytes=body_bytes,
        timeout_seconds=timeout_seconds,
        follow_redirects=follow_redirects,
        ssl_verification=ssl_verification,
        secret_header_names=secret_headers,
        body_type=body_type,
        body_content=body_content,
        auth_type=auth_type,
        secret_param_names=secret_params,
    )
