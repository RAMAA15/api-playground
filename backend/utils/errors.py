"""Domain exception hierarchy for API Playground backend execution."""


class ApiPlaygroundError(Exception):
    """Base error mapped to a structured JSON HTTP error response."""

    status_code = 400
    error_code = "BAD_REQUEST"

    def __init__(self, message: str, status_code: int | None = None, error_code: str | None = None):
        super().__init__(message)
        self.message = message
        if status_code is not None:
            self.status_code = status_code
        if error_code is not None:
            self.error_code = error_code


class RequestValidationError(ApiPlaygroundError):
    """Raised when client request inputs fail validation."""

    status_code = 400
    error_code = "VALIDATION_ERROR"


class SSRFBlockedError(ApiPlaygroundError):
    """Raised when a target URL or redirect resolves to a restricted host or IP."""

    status_code = 403
    error_code = "SSRF_BLOCKED"


class ExecutionTimeoutError(ApiPlaygroundError):
    """Raised when the upstream HTTP request exceeds the configured timeout."""

    status_code = 504
    error_code = "REQUEST_TIMEOUT"


class ResponseTooLargeError(ApiPlaygroundError):
    """Raised when an upstream response exceeds MAX_RESPONSE_BYTES."""

    status_code = 502
    error_code = "RESPONSE_TOO_LARGE"


class UpstreamRequestError(ApiPlaygroundError):
    """Raised when the upstream request fails due to network, TLS, or redirect errors."""

    status_code = 502
    error_code = "UPSTREAM_ERROR"


class DatabaseError(ApiPlaygroundError):
    """Raised when an internal SQLite database operation fails safely."""

    status_code = 500
    error_code = "DATABASE_ERROR"
