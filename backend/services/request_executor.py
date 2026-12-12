"""Controlled HTTP request execution service using Python Requests."""

import json
import socket
import time
from typing import Callable
from urllib.parse import urljoin

import requests

from backend.config import Config
from backend.utils.errors import (
    ExecutionTimeoutError,
    ResponseTooLargeError,
    UpstreamRequestError,
)
from backend.utils.security import (
    get_url_origin,
    strip_sensitive_headers,
    validate_target_url,
)
from backend.utils.validators import NormalizedExecutionRequest

REDIRECT_STATUS_CODES = frozenset({301, 302, 303, 307, 308})


def _read_bounded_response(
    response: requests.Response, max_response_bytes: int
) -> tuple[bytes, int]:
    """Read an upstream response stream while enforcing a strict byte limit."""
    content_length_raw = response.headers.get("Content-Length")
    if content_length_raw is not None:
        try:
            announced_length = int(content_length_raw.strip())
            if announced_length > max_response_bytes:
                raise ResponseTooLargeError(
                    f"Response body exceeds maximum allowed size of {max_response_bytes} bytes."
                )
        except ValueError:
            pass

    chunks: list[bytes] = []
    total_bytes = 0

    for chunk in response.iter_content(chunk_size=16384):
        if not chunk:
            continue
        total_bytes += len(chunk)
        if total_bytes > max_response_bytes:
            raise ResponseTooLargeError(
                f"Response body exceeds maximum allowed size of {max_response_bytes} bytes."
            )
        chunks.append(chunk)

    return b"".join(chunks), total_bytes


def _decode_response_body(
    raw_bytes: bytes, response: requests.Response
) -> tuple[str, bool, object | None]:
    """Decode raw bytes to text and parse JSON when applicable."""
    encoding = response.encoding or "utf-8"
    try:
        body_text = raw_bytes.decode(encoding, errors="replace")
    except LookupError:
        body_text = raw_bytes.decode("utf-8", errors="replace")

    content_type = (response.headers.get("Content-Type") or "").lower()
    looks_json = "application/json" in content_type or "+json" in content_type

    if looks_json and body_text.strip():
        try:
            parsed = json.loads(body_text)
            return body_text, True, parsed
        except json.JSONDecodeError:
            return body_text, False, None

    return body_text, False, None


def execute_request(
    req: NormalizedExecutionRequest,
    *,
    session: requests.Session | None = None,
    resolver: Callable[..., list] = socket.getaddrinfo,
    max_redirects: int = Config.MAX_REDIRECTS,
    max_response_bytes: int = Config.MAX_RESPONSE_BYTES,
) -> dict:
    """
    Execute a validated HTTP request with SSRF protection, manual redirect
    revalidation, configurable timeout, and bounded response reading.
    """
    owns_session = session is None
    active_session = session if session is not None else requests.Session()

    current_url = req.url
    current_method = req.method
    current_headers = list(req.headers)
    current_params: list[tuple[str, str]] | None = list(req.params)
    current_body = req.body_bytes

    start_time = time.perf_counter()

    try:
        for redirect_count in range(max_redirects + 1):
            validated_url, _ = validate_target_url(current_url, resolver=resolver)

            try:
                response = active_session.request(
                    method=current_method,
                    url=validated_url,
                    params=current_params,
                    headers=dict(current_headers),
                    data=current_body,
                    timeout=req.timeout_seconds,
                    allow_redirects=False,
                    verify=req.ssl_verification,
                    stream=True,
                )
            except requests.exceptions.Timeout as exc:
                raise ExecutionTimeoutError(
                    f"Request timed out after {req.timeout_seconds} seconds."
                ) from exc
            except requests.exceptions.SSLError as exc:
                raise UpstreamRequestError(
                    "SSL certificate verification failed for target host."
                ) from exc
            except requests.exceptions.RequestException as exc:
                raise UpstreamRequestError(
                    "Unable to complete request to target host."
                ) from exc

            is_redirect = (
                req.follow_redirects
                and response.status_code in REDIRECT_STATUS_CODES
                and "Location" in response.headers
            )

            if is_redirect:
                location = response.headers["Location"]
                status_code = response.status_code
                effective_url = response.url or validated_url
                response.close()

                if redirect_count >= max_redirects:
                    raise UpstreamRequestError(
                        f"Exceeded maximum redirect limit ({max_redirects})."
                    )

                next_url = urljoin(effective_url, location)
                validate_target_url(next_url, resolver=resolver)

                if get_url_origin(next_url) != get_url_origin(effective_url):
                    current_headers = strip_sensitive_headers(
                        current_headers,
                        set(req.secret_header_names),
                    )

                if status_code == 303 or (
                    status_code in {301, 302} and current_method == "POST"
                ):
                    current_method = "GET"
                    current_body = None
                    current_headers = [
                        (k, v)
                        for k, v in current_headers
                        if k.lower() not in {"content-type", "content-length"}
                    ]

                current_url = next_url
                current_params = None
                continue

            try:
                raw_bytes, size_bytes = _read_bounded_response(
                    response, max_response_bytes
                )
                body_text, is_json, parsed_body = _decode_response_body(
                    raw_bytes, response
                )
                elapsed_ms = int(round((time.perf_counter() - start_time) * 1000))

                return {
                    "status": response.status_code,
                    "statusText": response.reason or "",
                    "headers": dict(response.headers),
                    "body": body_text,
                    "isJson": is_json,
                    "parsedBody": parsed_body,
                    "responseTimeMs": elapsed_ms,
                    "responseSizeBytes": size_bytes,
                    "finalUrl": validated_url,
                }
            except requests.exceptions.Timeout as exc:
                raise ExecutionTimeoutError(
                    f"Request timed out after {req.timeout_seconds} seconds."
                ) from exc
            finally:
                response.close()

        raise UpstreamRequestError(
            f"Exceeded maximum redirect limit ({max_redirects})."
        )
    finally:
        if owns_session:
            active_session.close()
