/**
 * formatters.js
 * Pure JSON validation, formatting, byte/time display helpers,
 * and XSS-safe DOM syntax highlighting for request and response payloads.
 */

const JSON_TOKEN_REGEX =
  /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;

/**
 * Validates whether a string contains syntactically valid JSON.
 * Empty/whitespace-only text is reported as empty rather than a syntax error
 * so live editing does not warn on a blank payload.
 *
 * @param {string} rawText
 * @returns {{ valid: true, isEmpty: boolean, parsed: unknown } | { valid: false, isEmpty: false, error: string }}
 */
export function validateJsonText(rawText) {
  if (typeof rawText !== 'string') {
    return {
      valid: false,
      isEmpty: false,
      error: 'Body content must be text.',
    };
  }

  if (rawText.trim() === '') {
    return {
      valid: true,
      isEmpty: true,
      parsed: null,
    };
  }

  try {
    const parsed = JSON.parse(rawText);
    return {
      valid: true,
      isEmpty: false,
      parsed,
    };
  } catch (error) {
    const detail =
      error instanceof Error && error.message
        ? error.message
        : 'Invalid JSON syntax.';
    return {
      valid: false,
      isEmpty: false,
      error: detail,
    };
  }
}

/**
 * Formats valid JSON text using consistent indentation.
 * Never alters or overwrites invalid JSON input.
 *
 * @param {string} rawText
 * @param {number} [indent=2]
 * @returns {{ ok: true, formatted: string } | { ok: false, error: string, text: string }}
 */
export function formatJsonText(rawText, indent = 2) {
  const validation = validateJsonText(rawText);
  if (!validation.valid) {
    return {
      ok: false,
      error: validation.error,
      text: rawText,
    };
  }

  if (validation.isEmpty) {
    return {
      ok: false,
      error: 'Enter a JSON payload before formatting.',
      text: rawText,
    };
  }

  return {
    ok: true,
    formatted: JSON.stringify(validation.parsed, null, indent),
  };
}

/**
 * Formats byte counts into human-readable units (B, KB, MB).
 *
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Formats response latency in milliseconds or seconds.
 *
 * @param {number} ms
 * @returns {string}
 */
export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) {
    return '0 ms';
  }
  if (ms < 1000) {
    return `${Math.round(ms)} ms`;
  }
  return `${(ms / 1000).toFixed(2)} s`;
}

/**
 * Builds an XSS-safe DocumentFragment with syntax-highlighted JSON token spans.
 * Uses only createTextNode and createElement (never innerHTML).
 *
 * @param {string} jsonText
 * @returns {DocumentFragment}
 */
export function buildHighlightedJsonFragment(jsonText) {
  const fragment = document.createDocumentFragment();
  if (typeof jsonText !== 'string' || !jsonText) {
    return fragment;
  }

  let lastIndex = 0;
  JSON_TOKEN_REGEX.lastIndex = 0;

  let match = JSON_TOKEN_REGEX.exec(jsonText);
  while (match !== null) {
    if (match.index > lastIndex) {
      fragment.append(
        document.createTextNode(jsonText.slice(lastIndex, match.index))
      );
    }

    const token = match[0];
    let tokenClass = 'token-number';

    if (token.startsWith('"')) {
      tokenClass = match[2] ? 'token-key' : 'token-string';
    } else if (token === 'true' || token === 'false') {
      tokenClass = 'token-boolean';
    } else if (token === 'null') {
      tokenClass = 'token-null';
    }

    if (tokenClass === 'token-key') {
      // Keep the trailing colon outside the highlighted key token if present.
      const colonIndex = token.lastIndexOf('"') + 1;
      const keyPart = token.slice(0, colonIndex);
      const tailPart = token.slice(colonIndex);

      const span = document.createElement('span');
      span.className = 'token-key';
      span.textContent = keyPart;
      fragment.append(span);

      if (tailPart) {
        fragment.append(document.createTextNode(tailPart));
      }
    } else {
      const span = document.createElement('span');
      span.className = tokenClass;
      span.textContent = token;
      fragment.append(span);
    }

    lastIndex = match.index + token.length;
    match = JSON_TOKEN_REGEX.exec(jsonText);
  }

  if (lastIndex < jsonText.length) {
    fragment.append(document.createTextNode(jsonText.slice(lastIndex)));
  }

  return fragment;
}

/**
 * Formats an ISO-8601 timestamp into a concise relative label (e.g. '2m ago').
 *
 * @param {string | null | undefined} isoString
 * @param {number} [nowMs=Date.now()]
 * @returns {string}
 */
export function formatRelativeTimestamp(isoString, nowMs = Date.now()) {
  if (typeof isoString !== 'string' || !isoString.trim()) {
    return '—';
  }
  const timestampMs = Date.parse(isoString);
  if (!Number.isFinite(timestampMs)) {
    return '—';
  }

  const diffSeconds = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSeconds < 45) {
    return 'just now';
  }
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes}m ago`;
  }
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) {
    return `${diffDays}d ago`;
  }

  return new Date(timestampMs).toLocaleDateString();
}

/**
 * Formats an ISO-8601 timestamp into a readable local date/time string.
 *
 * @param {string | null | undefined} isoString
 * @returns {string}
 */
export function formatFullTimestamp(isoString) {
  if (typeof isoString !== 'string' || !isoString.trim()) {
    return 'Unknown time';
  }
  const parsedDate = new Date(isoString);
  if (Number.isNaN(parsedDate.getTime())) {
    return isoString;
  }
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    }).format(parsedDate);
  } catch {
    return parsedDate.toISOString();
  }
}
