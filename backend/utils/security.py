"""SSRF protection and URL destination validation utilities."""

import ipaddress
import socket
from typing import Callable
from urllib.parse import urlsplit

from backend.utils.errors import RequestValidationError, SSRFBlockedError

ALLOWED_SCHEMES = frozenset({"http", "https"})

BLOCKED_HOSTNAMES = frozenset(
    {
        "localhost",
        "localhost.localdomain",
        "ip6-localhost",
        "ip6-loopback",
        "metadata.google.internal",
        "metadata",
    }
)

BLOCKED_SUFFIXES = (".localhost", ".local", ".internal", ".localhost.localdomain")

CGNAT_NETWORK = ipaddress.ip_network("100.64.0.0/10")

SENSITIVE_HEADERS = frozenset(
    {"authorization", "proxy-authorization", "cookie", "x-api-key"}
)


def _is_control_or_whitespace(value: str) -> bool:
    """Return True if a string contains whitespace or ASCII control characters."""
    return any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in value)


def is_public_ip(raw_ip: str) -> bool:
    """Return True only if raw_ip is a globally routable public IP address."""
    if not raw_ip or "%" in raw_ip:
        return False

    try:
        ip_obj = ipaddress.ip_address(raw_ip)
    except ValueError:
        return False

    if isinstance(ip_obj, ipaddress.IPv6Address):
        if ip_obj.ipv4_mapped is not None:
            return is_public_ip(str(ip_obj.ipv4_mapped))
        if ip_obj.sixtofour is not None and not is_public_ip(str(ip_obj.sixtofour)):
            return False
        if ip_obj.teredo is not None:
            client_ip, server_ip = ip_obj.teredo
            if not (is_public_ip(str(client_ip)) and is_public_ip(str(server_ip))):
                return False

    if isinstance(ip_obj, ipaddress.IPv4Address) and ip_obj in CGNAT_NETWORK:
        return False

    if not ip_obj.is_global:
        return False

    disallowed_flags = (
        ip_obj.is_private,
        ip_obj.is_loopback,
        ip_obj.is_link_local,
        ip_obj.is_multicast,
        ip_obj.is_reserved,
        ip_obj.is_unspecified,
        bool(getattr(ip_obj, "is_site_local", False)),
    )
    return not any(disallowed_flags)


def _is_blocked_hostname(hostname: str) -> bool:
    """Return True if a hostname matches known local or internal naming conventions."""
    normalized = hostname.strip().rstrip(".").lower()
    if not normalized:
        return True
    if normalized in BLOCKED_HOSTNAMES:
        return True
    return normalized.endswith(BLOCKED_SUFFIXES)


def validate_url_structure(raw_url: str) -> tuple[str, str, int]:
    """Validate URL syntax, scheme, port, and absence of embedded credentials."""
    if not isinstance(raw_url, str) or not raw_url.strip():
        raise RequestValidationError("Request URL is required.")

    cleaned = raw_url.strip()
    if _is_control_or_whitespace(cleaned):
        raise RequestValidationError("Request URL cannot contain spaces or control characters.")

    try:
        parsed = urlsplit(cleaned)
    except ValueError as exc:
        raise RequestValidationError("Malformed request URL.") from exc

    scheme = parsed.scheme.lower()
    if scheme not in ALLOWED_SCHEMES:
        raise RequestValidationError("Only http:// and https:// URLs are supported.")

    if parsed.username is not None or parsed.password is not None:
        raise RequestValidationError("Embedded credentials in the URL are not allowed.")

    hostname = parsed.hostname
    if not hostname:
        raise RequestValidationError("Request URL must include a valid hostname.")

    try:
        port = parsed.port
    except ValueError as exc:
        raise RequestValidationError("Request URL contains an invalid port number.") from exc

    resolved_port = port if port is not None else (443 if scheme == "https" else 80)
    if not 1 <= resolved_port <= 65535:
        raise RequestValidationError("Port number must be between 1 and 65535.")

    return cleaned, hostname, resolved_port


def validate_target_url(
    raw_url: str,
    resolver: Callable[..., list] = socket.getaddrinfo,
) -> tuple[str, list[str]]:
    """
    Validate URL syntax and enforce SSRF protection against localhost, private IPs,
    internal hostnames, and DNS resolutions pointing to non-public addresses.

    Returns (validated_url, resolved_public_ips).
    """
    cleaned_url, hostname, port = validate_url_structure(raw_url)

    if _is_blocked_hostname(hostname):
        raise SSRFBlockedError(
            "Requests to localhost or internal hostnames are blocked."
        )

    # Check if hostname is already an IP literal before DNS lookup.
    try:
        ip_literal = ipaddress.ip_address(hostname)
    except ValueError:
        ip_literal = None

    if ip_literal is not None:
        if not is_public_ip(str(ip_literal)):
            raise SSRFBlockedError(
                "Requests to private, loopback, or restricted IP addresses are blocked."
            )
        return cleaned_url, [str(ip_literal)]

    try:
        addr_info = resolver(hostname, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise RequestValidationError(
            f"Unable to resolve target hostname: {hostname}"
        ) from exc

    resolved_ips: list[str] = []
    for entry in addr_info:
        sockaddr = entry[4]
        if not sockaddr:
            continue
        ip_str = sockaddr[0]
        if not is_public_ip(ip_str):
            raise SSRFBlockedError(
                "Target hostname resolves to a restricted or private IP address."
            )
        if ip_str not in resolved_ips:
            resolved_ips.append(ip_str)

    if not resolved_ips:
        raise RequestValidationError(f"No valid IP addresses found for host: {hostname}")

    return cleaned_url, resolved_ips


def get_url_origin(raw_url: str) -> tuple[str, str, int]:
    """Return normalized (scheme, hostname, port) origin tuple for redirect checks."""
    parsed = urlsplit(raw_url)
    scheme = parsed.scheme.lower()
    host = (parsed.hostname or "").lower()
    port = parsed.port or (443 if scheme == "https" else 80)
    return scheme, host, port


def strip_sensitive_headers(
    headers: list[tuple[str, str]],
    extra_secret_header_names: set[str] | None = None,
) -> list[tuple[str, str]]:
    """Remove sensitive authentication headers when redirecting across origins."""
    blocked = set(SENSITIVE_HEADERS)
    if extra_secret_header_names:
        blocked.update(name.lower() for name in extra_secret_header_names)
    return [(k, v) for k, v in headers if k.lower() not in blocked]
