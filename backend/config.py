"""Application configuration loaded from environment variables."""

import os
from pathlib import Path


def _parse_bool(raw_value: str | None, default: bool = False) -> bool:
    """Parse common boolean environment variable values safely."""
    if raw_value is None:
        return default
    return raw_value.strip().lower() in {"1", "true", "yes", "on"}


def _parse_int(
    raw_value: str | None,
    default: int,
    min_value: int,
    max_value: int,
    env_name: str,
) -> int:
    """Parse and range-validate an integer environment variable."""
    if raw_value is None or not raw_value.strip():
        return default
    try:
        parsed = int(raw_value.strip())
    except ValueError as exc:
        raise ValueError(f"Invalid {env_name} value: {raw_value!r}") from exc
    if not min_value <= parsed <= max_value:
        raise ValueError(
            f"{env_name} out of range ({min_value}-{max_value}): {parsed}"
        )
    return parsed


class Config:
    """Base configuration for the API Playground Flask backend."""

    APP_NAME = os.getenv("APP_NAME", "API Playground")
    APP_VERSION = os.getenv("APP_VERSION", "0.1.0")
    FLASK_ENV = os.getenv("FLASK_ENV", "development")
    DEBUG = _parse_bool(os.getenv("FLASK_DEBUG"), default=False)
    HOST = os.getenv("FLASK_HOST", "0.0.0.0")
    PORT = _parse_int(os.getenv("FLASK_PORT"), 5000, 1, 65535, "FLASK_PORT")
    JSON_SORT_KEYS = False
    FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
    DATABASE_PATH = os.getenv("DATABASE_PATH", "/app/data/api_playground.db")
    INIT_DB_ON_STARTUP = _parse_bool(os.getenv("INIT_DB_ON_STARTUP"), default=True)
    CORS_ALLOWED_ORIGINS = tuple(
        origin.strip()
        for origin in os.getenv("CORS_ALLOWED_ORIGINS", "").split(",")
        if origin.strip()
    )

    # HTTP Execution & Security Limits
    MIN_TIMEOUT_SECONDS = 1
    MAX_TIMEOUT_SECONDS = 120
    DEFAULT_TIMEOUT_SECONDS = _parse_int(
        os.getenv("REQUEST_DEFAULT_TIMEOUT"),
        30,
        MIN_TIMEOUT_SECONDS,
        MAX_TIMEOUT_SECONDS,
        "REQUEST_DEFAULT_TIMEOUT",
    )
    MAX_REDIRECTS = _parse_int(
        os.getenv("REQUEST_MAX_REDIRECTS"), 5, 0, 10, "REQUEST_MAX_REDIRECTS"
    )
    MAX_RESPONSE_BYTES = _parse_int(
        os.getenv("MAX_RESPONSE_BYTES"),
        2 * 1024 * 1024,
        1024,
        20 * 1024 * 1024,
        "MAX_RESPONSE_BYTES",
    )
    MAX_REQUEST_BODY_BYTES = _parse_int(
        os.getenv("MAX_REQUEST_BODY_BYTES"),
        1 * 1024 * 1024,
        1024,
        10 * 1024 * 1024,
        "MAX_REQUEST_BODY_BYTES",
    )
