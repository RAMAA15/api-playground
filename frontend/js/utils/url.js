/**
 * url.js
 * Pure URL validation and query-parameter synchronization utilities.
 */

let nextParamCounter = 1;

/**
 * Generates a unique identifier for a query parameter entry.
 *
 * @param {Set<string>} [usedIds]
 * @returns {string}
 */
export function createParamId(usedIds) {
  let candidate = `param-${nextParamCounter++}`;
  while (usedIds && usedIds.has(candidate)) {
    candidate = `param-${nextParamCounter++}`;
  }
  return candidate;
}

/**
 * Validates that a user-entered request URL is well-formed and uses HTTP or HTTPS.
 *
 * @param {string} rawUrl
 * @returns {{ valid: true, normalizedUrl: string, parsed: URL } | { valid: false, error: string }}
 */
export function validateRequestUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return { valid: false, error: 'Please enter a request URL.' };
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter a request URL.' };
  }

  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      error: 'Request URL cannot contain spaces.',
    };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error:
        'Enter a valid URL including http:// or https:// (for example, https://example.com/users).',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'Only http:// and https:// URLs are supported.',
    };
  }

  if (!parsed.hostname) {
    return {
      valid: false,
      error: 'Request URL must include a valid host name.',
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.href,
    parsed,
  };
}

/**
 * Extracts ordered query parameters from a valid HTTP/HTTPS URL, preserving repeated keys.
 * Returns null if the URL is not currently a valid HTTP/HTTPS URL.
 *
 * @param {string} rawUrl
 * @returns {Array<{ key: string, value: string }> | null}
 */
export function extractQueryParams(rawUrl) {
  const result = validateRequestUrl(rawUrl);
  if (!result.valid) {
    return null;
  }

  const pairs = [];
  for (const [key, value] of result.parsed.searchParams.entries()) {
    pairs.push({ key, value });
  }
  return pairs;
}

function isBlankDraftParam(param) {
  return (
    Boolean(param) &&
    param.enabled !== false &&
    String(param.key ?? '') === '' &&
    String(param.value ?? '') === ''
  );
}

/**
 * Synchronizes a tab's params list from its URL query string while:
 * - preserving repeated parameter keys in order,
 * - preserving existing parameter IDs where keys match,
 * - preserving blank draft rows and disabled (enabled: false) parameter rows,
 * - preserving existing enabled params when entering a base URL without a query string,
 * - and leaving existing params untouched while the URL is temporarily invalid/mid-edit.
 *
 * @param {string} rawUrl
 * @param {Array<{ id: string, key: string, value: string, enabled: boolean }>} [existingParams=[]]
 * @param {{ previousUrl?: string }} [options={}]
 * @returns {Array<{ id: string, key: string, value: string, enabled: boolean }>}
 */
export function syncParamsFromUrl(
  rawUrl,
  existingParams = [],
  { previousUrl = '' } = {}
) {
  const safeExisting = Array.isArray(existingParams) ? existingParams : [];
  const extracted = extractQueryParams(rawUrl);

  if (extracted === null) {
    return safeExisting;
  }

  const hasQueryDelimiter = typeof rawUrl === 'string' && rawUrl.includes('?');
  if (!hasQueryDelimiter) {
    const prevExtracted =
      typeof previousUrl === 'string' && previousUrl.includes('?')
        ? extractQueryParams(previousUrl)
        : null;
    const hadPreviousQueryParams =
      Array.isArray(prevExtracted) && prevExtracted.length > 0;

    if (!hadPreviousQueryParams) {
      return safeExisting;
    }

    return safeExisting.filter(
      (param) => param && (param.enabled === false || isBlankDraftParam(param))
    );
  }

  const usedIds = new Set(
    safeExisting.map((param) => param?.id).filter(Boolean)
  );
  const disabledParams = safeExisting.filter(
    (param) => param && param.enabled === false
  );
  const blankDraftParams = safeExisting.filter((param) =>
    isBlankDraftParam(param)
  );
  const enabledPoolByKey = new Map();

  for (const param of safeExisting) {
    if (!param || param.enabled === false || isBlankDraftParam(param)) {
      continue;
    }
    const bucket = enabledPoolByKey.get(param.key) ?? [];
    bucket.push(param);
    enabledPoolByKey.set(param.key, bucket);
  }

  const syncedEnabled = extracted.map(({ key, value }) => {
    const bucket = enabledPoolByKey.get(key);
    const reused = bucket && bucket.length > 0 ? bucket.shift() : null;
    const id = reused?.id ?? createParamId(usedIds);
    usedIds.add(id);

    return {
      id,
      key,
      value,
      enabled: true,
    };
  });

  return [...syncedEnabled, ...blankDraftParams, ...disabledParams];
}

/**
 * Rebuilds a valid HTTP/HTTPS URL's query string from enabled parameters while
 * preserving repeated keys, path, port, and hash fragment.
 * Returns the original URL string untouched if it is not a valid HTTP/HTTPS URL.
 *
 * @param {string} rawUrl
 * @param {Array<{ id: string, key: string, value: string, enabled: boolean }>} [params=[]]
 * @returns {string}
 */
export function buildUrlWithParams(rawUrl, params = []) {
  const validation = validateRequestUrl(rawUrl);
  if (!validation.valid) {
    return typeof rawUrl === 'string' ? rawUrl : '';
  }

  const searchParams = new URLSearchParams();
  const safeParams = Array.isArray(params) ? params : [];

  for (const param of safeParams) {
    if (!param || param.enabled === false) {
      continue;
    }
    const key = String(param.key ?? '');
    const value = String(param.value ?? '');
    if (key === '' && value === '') {
      continue;
    }
    searchParams.append(key, value);
  }

  const queryString = searchParams.toString();
  validation.parsed.search = queryString ? `?${queryString}` : '';
  return validation.parsed.href;
}
