/**
 * apiClient.js
 * Frontend HTTP client for communicating with the Flask backend (/api/execute, /api/history).
 * Never exposes authentication credentials in error messages or logs.
 */

/**
 * Resolves a backend API endpoint path safely for same-origin or local dev hosting.
 *
 * @param {string} apiPath - Path starting with '/' (e.g. '/api/execute' or '/api/history').
 * @returns {string}
 */
export function resolveApiUrl(apiPath) {
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname, port } = window.location;
    if (
      (protocol === 'http:' || protocol === 'https:') &&
      (port === '5000' || port === '')
    ) {
      return normalizedPath;
    }
    if (
      (protocol === 'http:' || protocol === 'https:') &&
      (hostname === 'localhost' || hostname === '127.0.0.1')
    ) {
      return `${protocol}//${hostname}:5000${normalizedPath}`;
    }
  }
  return `http://localhost:5000${normalizedPath}`;
}

/**
 * Resolves the backend execution endpoint URL safely for same-origin or local dev hosting.
 *
 * @returns {string}
 */
export function resolveExecuteEndpoint() {
  return resolveApiUrl('/api/execute');
}

/**
 * Converts a tab state object into the backend POST /api/execute JSON payload.
 *
 * @param {object} tab
 * @returns {object}
 */
export function buildExecutePayload(tab) {
  const safeAuth = tab?.auth ?? { type: 'none' };
  const safeSettings = tab?.settings ?? {};

  return {
    method: tab?.method ?? 'GET',
    url: (tab?.url ?? '').trim(),
    params: Array.isArray(tab?.params)
      ? tab.params.map(({ key, value, enabled }) => ({
          key: String(key ?? ''),
          value: String(value ?? ''),
          enabled: enabled !== false,
        }))
      : [],
    headers: Array.isArray(tab?.headers)
      ? tab.headers.map(({ key, value, enabled }) => ({
          key: String(key ?? ''),
          value: String(value ?? ''),
          enabled: enabled !== false,
        }))
      : [],
    body: {
      type: tab?.body?.type ?? 'none',
      content: typeof tab?.body?.content === 'string' ? tab.body.content : '',
    },
    auth: {
      type: safeAuth.type ?? 'none',
      bearer: {
        token: String(safeAuth.bearer?.token ?? ''),
      },
      basic: {
        username: String(safeAuth.basic?.username ?? ''),
        password: String(safeAuth.basic?.password ?? ''),
      },
      apiKey: {
        key: String(safeAuth.apiKey?.key ?? ''),
        value: String(safeAuth.apiKey?.value ?? ''),
        addTo: safeAuth.apiKey?.addTo === 'query' ? 'query' : 'header',
      },
    },
    settings: {
      timeoutSeconds: Number(safeSettings.timeoutSeconds ?? 30),
      followRedirects: safeSettings.followRedirects !== false,
      sslVerification: safeSettings.sslVerification !== false,
    },
  };
}

/**
 * Executes a JSON fetch request against the backend with standardized network and error handling.
 *
 * @param {string} url
 * @param {RequestInit & { fetchImpl?: typeof fetch, defaultError?: string }} [options]
 * @returns {Promise<{ ok: true, data: object } | { ok: false, aborted?: boolean, httpStatus: number, code: string, error: string }>}
 */
async function sendJsonRequest(
  url,
  {
    fetchImpl = globalThis.fetch,
    defaultError = 'Request failed.',
    ...fetchOptions
  } = {}
) {
  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      httpStatus: 0,
      code: 'FETCH_UNAVAILABLE',
      error: 'Fetch API is not available in this environment.',
    };
  }

  let response;
  try {
    response = await fetchImpl(url, fetchOptions);
  } catch (error) {
    if (error && error.name === 'AbortError') {
      return {
        ok: false,
        aborted: true,
        httpStatus: 0,
        code: 'ABORTED',
        error: 'Request was cancelled.',
      };
    }
    return {
      ok: false,
      httpStatus: 0,
      code: 'NETWORK_ERROR',
      error:
        'Unable to reach the API Playground backend server. Verify the backend container is running.',
    };
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    return {
      ok: false,
      httpStatus: response.status,
      code:
        typeof data?.code === 'string' && data.code
          ? data.code
          : 'REQUEST_FAILED',
      error:
        typeof data?.error === 'string' && data.error
          ? data.error
          : `${defaultError} (HTTP ${response.status}).`,
    };
  }

  if (!data || typeof data !== 'object') {
    return {
      ok: false,
      httpStatus: 502,
      code: 'INVALID_BACKEND_RESPONSE',
      error: 'Backend returned an unexpected empty response.',
    };
  }

  return {
    ok: true,
    data,
  };
}

/**
 * Sends a request specification to POST /api/execute and returns structured output or error.
 *
 * @param {object} tab
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal, endpointUrl?: string }} [options]
 * @returns {Promise<{ ok: true, data: object } | { ok: false, aborted?: boolean, httpStatus: number, code: string, error: string }>}
 */
export async function executeApiRequest(
  tab,
  {
    fetchImpl = globalThis.fetch,
    signal,
    endpointUrl = resolveExecuteEndpoint(),
  } = {}
) {
  const payload = buildExecutePayload(tab);
  return sendJsonRequest(endpointUrl, {
    fetchImpl,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
    defaultError: 'Request execution failed',
  });
}

/**
 * Fetches paginated, filtered request history from GET /api/history.
 *
 * @param {{ page?: number, limit?: number, method?: string, status?: string | number, search?: string }} [query]
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal, endpointUrl?: string }} [options]
 * @returns {Promise<{ ok: true, data: { items: object[], pagination: object } } | { ok: false, aborted?: boolean, httpStatus: number, code: string, error: string }>}
 */
export async function fetchHistoryList(
  query = {},
  {
    fetchImpl = globalThis.fetch,
    signal,
    endpointUrl = resolveApiUrl('/api/history'),
  } = {}
) {
  const searchParams = new URLSearchParams();
  if (query.page != null && String(query.page).trim()) {
    searchParams.set('page', String(query.page));
  }
  if (query.limit != null && String(query.limit).trim()) {
    searchParams.set('limit', String(query.limit));
  }
  if (typeof query.method === 'string' && query.method.trim()) {
    searchParams.set('method', query.method.trim().toUpperCase());
  }
  if (query.status != null && String(query.status).trim()) {
    searchParams.set('status', String(query.status).trim());
  }
  if (typeof query.search === 'string' && query.search.trim()) {
    searchParams.set('search', query.search.trim());
  }

  const queryString = searchParams.toString();
  const url = queryString ? `${endpointUrl}?${queryString}` : endpointUrl;

  return sendJsonRequest(url, {
    fetchImpl,
    method: 'GET',
    signal,
    defaultError: 'Failed to load request history',
  });
}

/**
 * Fetches a single history entry detail record from GET /api/history/<id>.
 *
 * @param {number | string} historyId
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal, endpointBaseUrl?: string }} [options]
 * @returns {Promise<{ ok: true, data: object } | { ok: false, aborted?: boolean, httpStatus: number, code: string, error: string }>}
 */
export async function fetchHistoryEntry(
  historyId,
  {
    fetchImpl = globalThis.fetch,
    signal,
    endpointBaseUrl = resolveApiUrl('/api/history'),
  } = {}
) {
  const cleanBase = endpointBaseUrl.replace(/\/+$/, '');
  const url = `${cleanBase}/${encodeURIComponent(String(historyId))}`;
  return sendJsonRequest(url, {
    fetchImpl,
    method: 'GET',
    signal,
    defaultError: 'Failed to load history entry',
  });
}

/**
 * Deletes an individual history entry using DELETE /api/history/<id>.
 *
 * @param {number | string} historyId
 * @param {{ fetchImpl?: typeof fetch, endpointBaseUrl?: string }} [options]
 * @returns {Promise<{ ok: true, data: { deleted: boolean, id: number } } | { ok: false, aborted?: boolean, httpStatus: number, code: string, error: string }>}
 */
export async function deleteHistoryEntry(
  historyId,
  {
    fetchImpl = globalThis.fetch,
    endpointBaseUrl = resolveApiUrl('/api/history'),
  } = {}
) {
  const cleanBase = endpointBaseUrl.replace(/\/+$/, '');
  const url = `${cleanBase}/${encodeURIComponent(String(historyId))}`;
  return sendJsonRequest(url, {
    fetchImpl,
    method: 'DELETE',
    defaultError: 'Failed to delete history entry',
  });
}
