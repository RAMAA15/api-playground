/**
 * store.js
 * Centralized pub/sub state container for API Playground frontend.
 */

import {
  DEFAULT_REQUEST_SETTINGS,
  DEFAULT_SETTINGS,
  REQUEST_TIMEOUT_MAX,
  REQUEST_TIMEOUT_MIN,
  SAMPLE_COLLECTIONS,
  SAMPLE_ENVIRONMENTS,
  SUPPORTED_METHODS,
  createDefaultTab,
  structuredCloneData,
} from '../data/sampleData.js';
import {
  buildUrlWithParams,
  createParamId,
  syncParamsFromUrl,
} from '../utils/url.js';

const THEME_STORAGE_KEY = 'api_playground_theme';
const WORKBENCH_STORAGE_KEY = 'api_playground_workbench_v1';
const AUTH_SECRETS_SESSION_KEY = 'api_playground_auth_secrets_v1';
const DEFAULT_HISTORY_LIMIT = 10;
const REDACTED_VALUE = '[REDACTED]';
const VALID_THEMES = new Set(['dark', 'light']);
const VALID_VIEWS = new Set([
  'home',
  'history',
  'collections',
  'environments',
  'settings',
]);
const VALID_CONFIG_TABS = new Set([
  'headers',
  'params',
  'body',
  'auth',
  'settings',
]);
const VALID_BODY_TYPES = new Set(['none', 'json', 'raw']);
const VALID_AUTH_TYPES = new Set(['none', 'bearer', 'basic', 'api-key']);
const VALID_API_KEY_LOCATIONS = new Set(['header', 'query']);
const VALID_RESPONSE_TABS = new Set(['pretty', 'raw', 'preview', 'headers']);
const VALID_RESPONSE_FORMATS = new Set(['json', 'text', 'html']);

/**
 * Validates a request timeout value (whole seconds between 1 and 120).
 *
 * @param {number | string} rawValue
 * @returns {{ valid: true, value: number } | { valid: false, error: string }}
 */
export function validateRequestTimeout(rawValue) {
  if (rawValue === null || rawValue === undefined) {
    return {
      valid: false,
      error: `Timeout must be a whole number between ${REQUEST_TIMEOUT_MIN} and ${REQUEST_TIMEOUT_MAX} seconds.`,
    };
  }

  const normalized =
    typeof rawValue === 'string' ? rawValue.trim() : String(rawValue);
  if (!/^-?\d+$/.test(normalized)) {
    return {
      valid: false,
      error: `Timeout must be a whole number between ${REQUEST_TIMEOUT_MIN} and ${REQUEST_TIMEOUT_MAX} seconds.`,
    };
  }

  const seconds = Number(normalized);
  if (
    !Number.isInteger(seconds) ||
    seconds < REQUEST_TIMEOUT_MIN ||
    seconds > REQUEST_TIMEOUT_MAX
  ) {
    return {
      valid: false,
      error: `Timeout must be between ${REQUEST_TIMEOUT_MIN} and ${REQUEST_TIMEOUT_MAX} seconds.`,
    };
  }

  return { valid: true, value: seconds };
}

/**
 * Safely reads the persisted theme from localStorage, falling back to default.
 *
 * @returns {'dark' | 'light'}
 */
function loadInitialTheme() {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && VALID_THEMES.has(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage errors (e.g., private browsing or restricted origin).
  }
  return DEFAULT_SETTINGS.theme;
}

/**
 * Safely persists the selected theme to localStorage.
 *
 * @param {'dark' | 'light'} theme
 */
function persistTheme(theme) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors so UI state still updates cleanly.
  }
}

/**
 * Extracts the highest positive integer suffix for IDs matching a prefix (e.g. 'tab-3' -> 3).
 *
 * @param {string[]} ids
 * @param {string} prefix
 * @returns {number}
 */
function getMaxNumericSuffix(ids, prefix) {
  let max = 0;
  for (const id of ids) {
    if (typeof id !== 'string' || !id.startsWith(prefix)) {
      continue;
    }
    const suffix = id.slice(prefix.length);
    if (/^\d+$/.test(suffix)) {
      const parsed = Number(suffix);
      if (Number.isSafeInteger(parsed) && parsed > max) {
        max = parsed;
      }
    }
  }
  return max;
}

/**
 * Normalizes a persisted key-value list ('headers' or 'params').
 *
 * @param {unknown} rawList
 * @returns {Array<{ id: string, key: string, value: string, enabled: boolean }>}
 */
function sanitizeKeyValueList(rawList) {
  if (!Array.isArray(rawList)) {
    return [];
  }
  const seenIds = new Set();
  const normalized = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id) {
      continue;
    }
    if (seenIds.has(item.id)) {
      continue;
    }
    seenIds.add(item.id);
    normalized.push({
      id: item.id,
      key: typeof item.key === 'string' ? item.key : '',
      value: typeof item.value === 'string' ? item.value : '',
      enabled: item.enabled !== false,
    });
  }
  return normalized;
}

/**
 * Strips authentication secret values before persisting tab data to localStorage.
 *
 * @param {object} tab
 * @returns {object}
 */
function stripAuthSecretsForLocalStorage(tab) {
  const auth = tab.auth ?? { type: 'none' };
  return {
    ...tab,
    isLoading: false,
    auth: {
      type: VALID_AUTH_TYPES.has(auth.type) ? auth.type : 'none',
      bearer: {
        token: '',
      },
      basic: {
        username: typeof auth.basic?.username === 'string' ? auth.basic.username : '',
        password: '',
      },
      apiKey: {
        key: typeof auth.apiKey?.key === 'string' ? auth.apiKey.key : '',
        value: '',
        addTo: VALID_API_KEY_LOCATIONS.has(auth.apiKey?.addTo)
          ? auth.apiKey.addTo
          : 'header',
      },
    },
  };
}

/**
 * Reads per-tab authentication secrets from sessionStorage safely.
 *
 * @returns {Record<string, { bearerToken?: string, basicPassword?: string, apiKeyValue?: string }>}
 */
function loadSessionAuthSecrets() {
  try {
    const raw = window?.sessionStorage?.getItem(AUTH_SECRETS_SESSION_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed;
  } catch {
    return {};
  }
}

/**
 * Persists per-tab authentication secrets in sessionStorage only (never localStorage).
 *
 * @param {object[]} tabs
 */
function persistSessionAuthSecrets(tabs) {
  try {
    if (!window?.sessionStorage) {
      return;
    }
    const secretMap = {};
    let hasAnySecret = false;

    for (const tab of tabs) {
      if (!tab?.id || !tab.auth) {
        continue;
      }
      const bearerToken =
        typeof tab.auth.bearer?.token === 'string' ? tab.auth.bearer.token : '';
      const basicPassword =
        typeof tab.auth.basic?.password === 'string' ? tab.auth.basic.password : '';
      const apiKeyValue =
        typeof tab.auth.apiKey?.value === 'string' ? tab.auth.apiKey.value : '';

      if (bearerToken || basicPassword || apiKeyValue) {
        secretMap[tab.id] = {
          bearerToken,
          basicPassword,
          apiKeyValue,
        };
        hasAnySecret = true;
      }
    }

    if (hasAnySecret) {
      window.sessionStorage.setItem(
        AUTH_SECRETS_SESSION_KEY,
        JSON.stringify(secretMap)
      );
    } else {
      window.sessionStorage.removeItem(AUTH_SECRETS_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors so UI state still updates cleanly.
  }
}

/**
 * Persists non-secret workbench tabs and activeTabId to localStorage.
 *
 * @param {object[]} tabs
 * @param {string} activeTabId
 */
function persistWorkbenchState(tabs, activeTabId) {
  try {
    const payload = {
      tabs: tabs.map(stripAuthSecretsForLocalStorage),
      activeTabId,
    };
    window.localStorage.setItem(WORKBENCH_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors so UI state still updates cleanly.
  }
}

/**
 * Normalizes a single restored tab against current defaults and session secrets.
 *
 * @param {unknown} rawTab
 * @param {object | undefined} sessionSecrets
 * @returns {object | null}
 */
function restoreTab(rawTab, sessionSecrets) {
  if (!rawTab || typeof rawTab !== 'object' || typeof rawTab.id !== 'string' || !rawTab.id.trim()) {
    return null;
  }

  const title =
    typeof rawTab.title === 'string' && rawTab.title.trim()
      ? rawTab.title
      : 'New Request';
  const base = createDefaultTab(rawTab.id, title, { blank: true });

  const rawSettings = rawTab.settings && typeof rawTab.settings === 'object'
    ? rawTab.settings
    : {};
  const timeoutResult = validateRequestTimeout(rawSettings.timeoutSeconds);

  return {
    ...base,
    method: SUPPORTED_METHODS.includes(rawTab.method) ? rawTab.method : base.method,
    url: typeof rawTab.url === 'string' ? rawTab.url : base.url,
    activeConfigTab: VALID_CONFIG_TABS.has(rawTab.activeConfigTab)
      ? rawTab.activeConfigTab
      : base.activeConfigTab,
    activeResponseTab: VALID_RESPONSE_TABS.has(rawTab.activeResponseTab)
      ? rawTab.activeResponseTab
      : base.activeResponseTab,
    responseFormat: VALID_RESPONSE_FORMATS.has(rawTab.responseFormat)
      ? rawTab.responseFormat
      : base.responseFormat,
    headers: Array.isArray(rawTab.headers)
      ? sanitizeKeyValueList(rawTab.headers)
      : base.headers,
    params: Array.isArray(rawTab.params)
      ? sanitizeKeyValueList(rawTab.params)
      : base.params,
    body: {
      type: VALID_BODY_TYPES.has(rawTab.body?.type)
        ? rawTab.body.type
        : base.body.type,
      content:
        typeof rawTab.body?.content === 'string'
          ? rawTab.body.content
          : base.body.content,
    },
    auth: {
      type: VALID_AUTH_TYPES.has(rawTab.auth?.type)
        ? rawTab.auth.type
        : base.auth.type,
      bearer: {
        token:
          typeof sessionSecrets?.bearerToken === 'string'
            ? sessionSecrets.bearerToken
            : '',
      },
      basic: {
        username:
          typeof rawTab.auth?.basic?.username === 'string'
            ? rawTab.auth.basic.username
            : '',
        password:
          typeof sessionSecrets?.basicPassword === 'string'
            ? sessionSecrets.basicPassword
            : '',
      },
      apiKey: {
        key:
          typeof rawTab.auth?.apiKey?.key === 'string'
            ? rawTab.auth.apiKey.key
            : '',
        value:
          typeof sessionSecrets?.apiKeyValue === 'string'
            ? sessionSecrets.apiKeyValue
            : '',
        addTo: VALID_API_KEY_LOCATIONS.has(rawTab.auth?.apiKey?.addTo)
          ? rawTab.auth.apiKey.addTo
          : 'header',
      },
    },
    settings: {
      timeoutSeconds: timeoutResult.valid
        ? timeoutResult.value
        : DEFAULT_REQUEST_SETTINGS.timeoutSeconds,
      followRedirects:
        typeof rawSettings.followRedirects === 'boolean'
          ? rawSettings.followRedirects
          : DEFAULT_REQUEST_SETTINGS.followRedirects,
      sslVerification:
        typeof rawSettings.sslVerification === 'boolean'
          ? rawSettings.sslVerification
          : DEFAULT_REQUEST_SETTINGS.sslVerification,
      autoFormatJson:
        typeof rawSettings.autoFormatJson === 'boolean'
          ? rawSettings.autoFormatJson
          : DEFAULT_REQUEST_SETTINGS.autoFormatJson,
    },
    isLoading: false,
    error:
      rawTab.error && typeof rawTab.error === 'object' ? rawTab.error : null,
    response:
      rawTab.response && typeof rawTab.response === 'object'
        ? {
            ...rawTab.response,
            body:
              typeof rawTab.response.body === 'string'
                ? rawTab.response.body
                : JSON.stringify(rawTab.response.body ?? '', null, 2),
          }
        : base.response,
  };
}

/**
 * Builds a concise, human-readable tab label for a loaded history entry.
 *
 * @param {string} method
 * @param {string} rawUrl
 * @returns {string}
 */
function buildHistoryTabTitle(method, rawUrl) {
  let suffix = 'History Request';
  if (typeof rawUrl === 'string' && rawUrl.trim()) {
    try {
      const parsed = new URL(rawUrl);
      const pathPart = parsed.pathname && parsed.pathname !== '/'
        ? parsed.pathname
        : parsed.hostname;
      suffix = pathPart || rawUrl.trim();
    } catch {
      suffix = rawUrl.trim();
    }
  }
  const full = `${method} ${suffix}`.trim();
  return full.length > 28 ? `${full.slice(0, 27)}…` : full;
}

/**
 * Converts a redacted-safe history entry into a new request tab without secrets.
 *
 * @param {string} tabId
 * @param {object} entry
 * @returns {object}
 */
function buildTabFromHistoryEntry(tabId, entry) {
  const method = SUPPORTED_METHODS.includes(entry?.method)
    ? entry.method
    : 'GET';
  const url = typeof entry?.url === 'string' ? entry.url : '';
  const title = buildHistoryTabTitle(method, url);
  const base = createDefaultTab(tabId, title, { blank: true });

  const rawHeaders = Array.isArray(entry?.headers) ? entry.headers : [];
  const usedHeaderIds = new Set();
  const headers = rawHeaders
    .filter((item) => item && typeof item === 'object')
    .map((item, idx) => {
      let id = `hdr-${idx + 1}`;
      while (usedHeaderIds.has(id)) {
        id = `hdr-${usedHeaderIds.size + idx + 1}`;
      }
      usedHeaderIds.add(id);
      const key = String(item.key ?? '');
      const value = String(item.value ?? '');
      return {
        id,
        key,
        value,
        enabled: value === REDACTED_VALUE ? false : item.enabled !== false,
      };
    });

  const rawParams = Array.isArray(entry?.params) ? entry.params : [];
  let params = [];
  if (rawParams.length > 0) {
    const usedParamIds = new Set();
    params = rawParams
      .filter((item) => item && typeof item === 'object')
      .map((item) => {
        const id = createParamId(usedParamIds);
        usedParamIds.add(id);
        const key = String(item.key ?? '');
        const value = String(item.value ?? '');
        return {
          id,
          key,
          value,
          enabled: value === REDACTED_VALUE ? false : item.enabled !== false,
        };
      });
  } else if (url) {
    params = syncParamsFromUrl(url, []);
  }

  const bodyType = VALID_BODY_TYPES.has(entry?.body?.type)
    ? entry.body.type
    : 'none';
  const bodyContent =
    typeof entry?.body?.content === 'string' ? entry.body.content : '';

  const authType = VALID_AUTH_TYPES.has(entry?.authType)
    ? entry.authType
    : 'none';

  let error = null;
  let response = null;

  if (typeof entry?.errorCode === 'string' && entry.errorCode) {
    error = {
      status: Number(entry.responseStatus ?? 0),
      code: entry.errorCode,
      message:
        typeof entry.errorMessage === 'string' && entry.errorMessage
          ? entry.errorMessage
          : 'Request execution failed.',
    };
  } else if (
    entry?.responseStatus !== null &&
    entry?.responseStatus !== undefined &&
    Number.isFinite(Number(entry.responseStatus))
  ) {
    const responseBodyText =
      typeof entry.responseBody === 'string' ? entry.responseBody : '';
    let isJson = false;
    let parsedBody = null;
    if (responseBodyText.trim()) {
      try {
        parsedBody = JSON.parse(responseBodyText);
        isJson = true;
      } catch {
        isJson = false;
        parsedBody = null;
      }
    }
    response = {
      isMock: false,
      isHistorySnapshot: true,
      status: Number(entry.responseStatus),
      statusText:
        typeof entry.responseStatusText === 'string'
          ? entry.responseStatusText
          : '',
      responseTimeMs: Number(entry.responseTimeMs ?? 0),
      responseSizeBytes: Number(entry.responseSizeBytes ?? 0),
      headers:
        entry.responseHeaders && typeof entry.responseHeaders === 'object'
          ? { ...entry.responseHeaders }
          : {},
      body: responseBodyText,
      isJson,
      parsedBody,
    };
  }

  return {
    ...base,
    method,
    url,
    headers,
    params,
    body: {
      type: bodyType,
      content: bodyContent,
    },
    auth: {
      ...base.auth,
      type: authType,
    },
    error,
    response,
  };
}

/**
 * Restores persisted workbench tabs, activeTabId, and ID counters safely.
 *
 * @returns {{ tabs: object[], activeTabId: string, nextTabNumber: number, nextHeaderNumber: number }}
 */
function loadInitialWorkbenchState() {
  const fallbackTabs = [createDefaultTab('tab-1', 'New Request')];
  const fallback = {
    tabs: fallbackTabs,
    activeTabId: 'tab-1',
    nextTabNumber: 2,
    nextHeaderNumber: 2,
  };

  try {
    const raw = window.localStorage.getItem(WORKBENCH_STORAGE_KEY);
    if (!raw) {
      return fallback;
    }

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tabs)) {
      return fallback;
    }

    const sessionSecrets = loadSessionAuthSecrets();
    const seenTabIds = new Set();
    const restoredTabs = [];

    for (const rawTab of parsed.tabs) {
      const tabId = rawTab?.id;
      if (typeof tabId !== 'string' || seenTabIds.has(tabId)) {
        continue;
      }
      const restored = restoreTab(rawTab, sessionSecrets[tabId]);
      if (restored) {
        seenTabIds.add(restored.id);
        restoredTabs.push(restored);
      }
    }

    if (restoredTabs.length === 0) {
      return fallback;
    }

    const validActiveTabId = restoredTabs.some(
      (tab) => tab.id === parsed.activeTabId
    )
      ? parsed.activeTabId
      : restoredTabs[0].id;

    const maxTabSuffix = getMaxNumericSuffix(
      restoredTabs.map((tab) => tab.id),
      'tab-'
    );
    const maxHeaderSuffix = getMaxNumericSuffix(
      restoredTabs.flatMap((tab) => (tab.headers || []).map((hdr) => hdr.id)),
      'hdr-'
    );

    return {
      tabs: restoredTabs,
      activeTabId: validActiveTabId,
      nextTabNumber: Math.max(2, maxTabSuffix + 1),
      nextHeaderNumber: Math.max(2, maxHeaderSuffix + 1),
    };
  } catch {
    return fallback;
  }
}

/**
 * Creates a centralized application state store with subscription support.
 *
 * @returns {object} Store API
 */
export function createStore() {
  const initialWorkbench = loadInitialWorkbenchState();
  let nextTabNumber = initialWorkbench.nextTabNumber;
  let nextHeaderNumber = initialWorkbench.nextHeaderNumber;

  let state = {
    theme: loadInitialTheme(),
    activeView: DEFAULT_SETTINGS.activeView,
    isMobileSidebarOpen: false,
    tabs: initialWorkbench.tabs,
    activeTabId: initialWorkbench.activeTabId,
    selectedHistoryId: null,
    history: [],
    historyPagination: {
      page: 1,
      limit: DEFAULT_HISTORY_LIMIT,
      total: 0,
      totalPages: 0,
    },
    historyFilters: {
      search: '',
      method: '',
      status: '',
    },
    historyLoading: false,
    historyError: null,
    historyRefreshVersion: 0,
    collections: structuredCloneData(SAMPLE_COLLECTIONS),
    environments: structuredCloneData(SAMPLE_ENVIRONMENTS),
    activeEnvironmentId: SAMPLE_ENVIRONMENTS[0]?.id ?? null,
  };

  /** @type {Set<(state: object, prevState: object, action: string) => void>} */
  const listeners = new Set();

  /**
   * Notifies all registered subscribers of a state transition.
   *
   * @param {object} prevState
   * @param {string} action
   */
  function notify(prevState, action) {
    for (const listener of listeners) {
      listener(state, prevState, action);
    }
  }

  /**
   * Updates top-level state immutably, persists workbench changes, and triggers subscribers.
   *
   * @param {object} partialState
   * @param {string} action
   */
  function setState(partialState, action) {
    const prevState = state;
    state = {
      ...state,
      ...partialState,
    };
    if ('tabs' in partialState || 'activeTabId' in partialState) {
      persistWorkbenchState(state.tabs, state.activeTabId);
      persistSessionAuthSecrets(state.tabs);
    }
    notify(prevState, action);
  }

  /**
   * Generates a unique ID for a key-value collection on a tab.
   *
   * @param {'param' | 'hdr'} prefix
   * @param {object[]} existingItems
   * @returns {string}
   */
  function createUniqueItemId(prefix, existingItems) {
    const usedIds = new Set(existingItems.map((item) => item?.id).filter(Boolean));
    if (prefix === 'param') {
      return createParamId(usedIds);
    }
    let candidate = `${prefix}-${nextHeaderNumber++}`;
    while (usedIds.has(candidate)) {
      candidate = `${prefix}-${nextHeaderNumber++}`;
    }
    return candidate;
  }

  /**
   * Appends a new blank enabled item to a tab's key-value list ('params' or 'headers').
   *
   * @param {'params' | 'headers'} listKey
   * @param {'param' | 'hdr'} idPrefix
   * @param {string} actionName
   * @returns {object | null}
   */
  function addKeyValueItem(listKey, idPrefix, actionName) {
    const activeTab = state.tabs.find((tab) => tab.id === state.activeTabId);
    if (!activeTab) {
      return null;
    }
    const existingItems = Array.isArray(activeTab[listKey]) ? activeTab[listKey] : [];
    const newItem = {
      id: createUniqueItemId(idPrefix, existingItems),
      key: '',
      value: '',
      enabled: true,
    };
    const nextItems = [...existingItems, newItem];
    const nextTabs = state.tabs.map((tab) =>
      tab.id === state.activeTabId ? { ...tab, [listKey]: nextItems } : tab
    );
    setState({ tabs: nextTabs }, actionName);
    return newItem;
  }

  /**
   * Updates key/value on a tab's key-value item, optionally syncing URL query params.
   *
   * @param {'params' | 'headers'} listKey
   * @param {string} itemId
   * @param {{ key?: string, value?: string }} patch
   * @param {string} actionName
   * @param {boolean} syncUrl
   * @returns {boolean}
   */
  function updateKeyValueItem(listKey, itemId, patch, actionName, syncUrl) {
    if (!itemId || !patch || typeof patch !== 'object') {
      return false;
    }
    const activeTab = state.tabs.find((tab) => tab.id === state.activeTabId);
    if (!activeTab || !Array.isArray(activeTab[listKey])) {
      return false;
    }

    let found = false;
    const nextItems = activeTab[listKey].map((item) => {
      if (item.id !== itemId) {
        return item;
      }
      found = true;
      return {
        ...item,
        key: typeof patch.key === 'string' ? patch.key : item.key,
        value: typeof patch.value === 'string' ? patch.value : item.value,
      };
    });

    if (!found) {
      return false;
    }

    const updatedTabPatch = syncUrl
      ? { [listKey]: nextItems, url: buildUrlWithParams(activeTab.url, nextItems) }
      : { [listKey]: nextItems };
    const nextTabs = state.tabs.map((tab) =>
      tab.id === state.activeTabId ? { ...tab, ...updatedTabPatch } : tab
    );
    setState({ tabs: nextTabs }, actionName);
    return true;
  }

  /**
   * Toggles enabled state on a tab's key-value item, optionally syncing URL query params.
   *
   * @param {'params' | 'headers'} listKey
   * @param {string} itemId
   * @param {string} actionName
   * @param {boolean} syncUrl
   * @returns {boolean}
   */
  function toggleKeyValueItem(listKey, itemId, actionName, syncUrl) {
    if (!itemId) {
      return false;
    }
    const activeTab = state.tabs.find((tab) => tab.id === state.activeTabId);
    if (!activeTab || !Array.isArray(activeTab[listKey])) {
      return false;
    }

    let found = false;
    const nextItems = activeTab[listKey].map((item) => {
      if (item.id !== itemId) {
        return item;
      }
      found = true;
      return {
        ...item,
        enabled: item.enabled === false,
      };
    });

    if (!found) {
      return false;
    }

    const updatedTabPatch = syncUrl
      ? { [listKey]: nextItems, url: buildUrlWithParams(activeTab.url, nextItems) }
      : { [listKey]: nextItems };
    const nextTabs = state.tabs.map((tab) =>
      tab.id === state.activeTabId ? { ...tab, ...updatedTabPatch } : tab
    );
    setState({ tabs: nextTabs }, actionName);
    return true;
  }

  /**
   * Removes an item from a tab's key-value list, optionally syncing URL query params.
   *
   * @param {'params' | 'headers'} listKey
   * @param {string} itemId
   * @param {string} actionName
   * @param {boolean} syncUrl
   * @returns {boolean}
   */
  function removeKeyValueItem(listKey, itemId, actionName, syncUrl) {
    if (!itemId) {
      return false;
    }
    const activeTab = state.tabs.find((tab) => tab.id === state.activeTabId);
    if (!activeTab || !Array.isArray(activeTab[listKey])) {
      return false;
    }

    const nextItems = activeTab[listKey].filter((item) => item.id !== itemId);
    if (nextItems.length === activeTab[listKey].length) {
      return false;
    }

    const updatedTabPatch = syncUrl
      ? { [listKey]: nextItems, url: buildUrlWithParams(activeTab.url, nextItems) }
      : { [listKey]: nextItems };
    const nextTabs = state.tabs.map((tab) =>
      tab.id === state.activeTabId ? { ...tab, ...updatedTabPatch } : tab
    );
    setState({ tabs: nextTabs }, actionName);
    return true;
  }

  return {
    /**
     * Returns the current state object.
     *
     * @returns {object}
     */
    getState() {
      return state;
    },

    /**
     * Subscribes to state updates. Returns an unsubscribe callback.
     *
     * @param {(state: object, prevState: object, action: string) => void} listener
     * @returns {() => void}
     */
    subscribe(listener) {
      if (typeof listener !== 'function') {
        throw new TypeError('Store subscriber must be a function.');
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /**
     * Sets the active color theme ('dark' or 'light').
     *
     * @param {'dark' | 'light'} theme
     */
    setTheme(theme) {
      if (!VALID_THEMES.has(theme) || state.theme === theme) {
        return;
      }
      persistTheme(theme);
      setState({ theme }, 'theme:set');
    },

    /**
     * Toggles between dark and light themes.
     */
    toggleTheme() {
      const nextTheme = state.theme === 'dark' ? 'light' : 'dark';
      this.setTheme(nextTheme);
    },

    /**
     * Switches the active workspace section from the sidebar navigation.
     *
     * @param {string} viewName
     */
    setActiveView(viewName) {
      if (!VALID_VIEWS.has(viewName)) {
        return;
      }
      if (state.activeView === viewName && !state.isMobileSidebarOpen) {
        return;
      }
      setState(
        {
          activeView: viewName,
          isMobileSidebarOpen: false,
        },
        'view:set'
      );
    },

    /**
     * Opens or closes the mobile navigation drawer.
     *
     * @param {boolean} isOpen
     */
    setMobileSidebarOpen(isOpen) {
      const normalized = Boolean(isOpen);
      if (state.isMobileSidebarOpen === normalized) {
        return;
      }
      setState({ isMobileSidebarOpen: normalized }, 'sidebar:mobileToggle');
    },

    /**
     * Toggles the mobile navigation drawer open/closed.
     */
    toggleMobileSidebar() {
      this.setMobileSidebarOpen(!state.isMobileSidebarOpen);
    },

    /**
     * Returns the currently active request tab object.
     *
     * @returns {object | null}
     */
    getActiveTab() {
      return state.tabs.find((tab) => tab.id === state.activeTabId) ?? null;
    },

    /**
     * Selects an existing open request tab by ID.
     *
     * @param {string} tabId
     */
    setActiveTab(tabId) {
      const exists = state.tabs.some((tab) => tab.id === tabId);
      if (!exists || state.activeTabId === tabId) {
        return;
      }
      setState({ activeTabId: tabId }, 'tabs:select');
    },

    /**
     * Creates and activates a new blank request tab.
     *
     * @returns {object} Newly created tab object.
     */
    addTab() {
      const tabNumber = nextTabNumber++;
      const newTab = createDefaultTab(
        `tab-${tabNumber}`,
        `New Request ${tabNumber}`,
        { blank: true }
      );
      setState(
        {
          tabs: [...state.tabs, newTab],
          activeTabId: newTab.id,
        },
        'tabs:add'
      );
      return newTab;
    },

    /**
     * Closes an individual tab while preventing closing the last remaining tab.
     *
     * @param {string} tabId
     * @returns {boolean} True if a tab was closed, false otherwise.
     */
    closeTab(tabId) {
      if (state.tabs.length <= 1) {
        return false;
      }

      const targetIndex = state.tabs.findIndex((tab) => tab.id === tabId);
      if (targetIndex === -1) {
        return false;
      }

      const nextTabs = state.tabs.filter((tab) => tab.id !== tabId);
      let nextActiveTabId = state.activeTabId;

      if (state.activeTabId === tabId) {
        const fallbackIndex = Math.max(0, targetIndex - 1);
        nextActiveTabId = nextTabs[fallbackIndex].id;
      }

      setState(
        {
          tabs: nextTabs,
          activeTabId: nextActiveTabId,
        },
        'tabs:close'
      );
      return true;
    },

    /**
     * Updates properties on the currently active request tab.
     *
     * @param {object} patch
     */
    updateActiveTab(patch) {
      if (!patch || typeof patch !== 'object') {
        return;
      }
      const nextTabs = state.tabs.map((tab) =>
        tab.id === state.activeTabId ? { ...tab, ...patch } : tab
      );
      setState({ tabs: nextTabs }, 'tabs:updateActive');
    },

    /**
     * Validates and sets the HTTP method on the currently active request tab.
     *
     * @param {string} method - One of SUPPORTED_METHODS.
     * @returns {boolean} True if updated or already set to valid method, false if invalid.
     */
    setActiveMethod(method) {
      if (!SUPPORTED_METHODS.includes(method)) {
        return false;
      }
      const activeTab = this.getActiveTab();
      if (!activeTab) {
        return false;
      }
      if (activeTab.method !== method) {
        this.updateActiveTab({ method });
      }
      return true;
    },

    /**
     * Saves the URL on the active request tab and synchronizes query params.
     *
     * @param {string} rawUrl
     * @returns {boolean} True if active tab was updated, false otherwise.
     */
    setActiveUrl(rawUrl) {
      if (typeof rawUrl !== 'string') {
        return false;
      }
      const activeTab = this.getActiveTab();
      if (!activeTab) {
        return false;
      }
      const nextParams = syncParamsFromUrl(rawUrl, activeTab.params, {
        previousUrl: activeTab.url,
      });
      if (activeTab.url === rawUrl && activeTab.params === nextParams) {
        return true;
      }
      const nextTabs = state.tabs.map((tab) =>
        tab.id === state.activeTabId
          ? { ...tab, url: rawUrl, params: nextParams }
          : tab
      );
      setState({ tabs: nextTabs }, 'tabs:updateUrl');
      return true;
    },

    /**
     * Sets the active configuration sub-tab (Headers, Params, Body, Auth, Settings) on the active tab.
     *
     * @param {string} configTab
     * @returns {boolean}
     */
    setActiveConfigTab(configTab) {
      if (!VALID_CONFIG_TABS.has(configTab)) {
        return false;
      }
      const activeTab = this.getActiveTab();
      if (!activeTab || activeTab.activeConfigTab === configTab) {
        return false;
      }
      const nextTabs = state.tabs.map((tab) =>
        tab.id === state.activeTabId
          ? { ...tab, activeConfigTab: configTab }
          : tab
      );
      setState({ tabs: nextTabs }, 'tabs:updateConfigTab');
      return true;
    },

    /**
     * Appends a new blank enabled query parameter row to the active tab.
     *
     * @returns {object | null} Newly created parameter object.
     */
    addParam() {
      return addKeyValueItem('params', 'param', 'tabs:addParam');
    },

    /**
     * Updates key/value on an existing parameter row while preserving its ID and updating the URL.
     *
     * @param {string} paramId
     * @param {{ key?: string, value?: string }} patch
     * @returns {boolean}
     */
    updateParam(paramId, patch) {
      return updateKeyValueItem('params', paramId, patch, 'tabs:updateParams', true);
    },

    /**
     * Toggles the enabled state of a parameter row and updates the active URL query string.
     *
     * @param {string} paramId
     * @returns {boolean}
     */
    toggleParam(paramId) {
      return toggleKeyValueItem('params', paramId, 'tabs:toggleParam', true);
    },

    /**
     * Removes a parameter row from the active tab and updates the active URL query string.
     *
     * @param {string} paramId
     * @returns {boolean}
     */
    removeParam(paramId) {
      return removeKeyValueItem('params', paramId, 'tabs:removeParam', true);
    },

    /**
     * Appends a new blank enabled header row to the active tab.
     *
     * @returns {object | null} Newly created header object.
     */
    addHeader() {
      return addKeyValueItem('headers', 'hdr', 'tabs:addHeader');
    },

    /**
     * Updates key/value on an existing header row while preserving its ID.
     *
     * @param {string} headerId
     * @param {{ key?: string, value?: string }} patch
     * @returns {boolean}
     */
    updateHeader(headerId, patch) {
      return updateKeyValueItem('headers', headerId, patch, 'tabs:updateHeaders', false);
    },

    /**
     * Toggles the enabled state of a header row on the active tab.
     *
     * @param {string} headerId
     * @returns {boolean}
     */
    toggleHeader(headerId) {
      return toggleKeyValueItem('headers', headerId, 'tabs:toggleHeader', false);
    },

    /**
     * Removes a header row from the active tab.
     *
     * @param {string} headerId
     * @returns {boolean}
     */
    removeHeader(headerId) {
      return removeKeyValueItem('headers', headerId, 'tabs:removeHeader', false);
    },

    /**
     * Sets the active request body type ('none', 'json', or 'raw') while preserving content.
     *
     * @param {'none' | 'json' | 'raw'} bodyType
     * @returns {boolean}
     */
    setBodyType(bodyType) {
      if (!VALID_BODY_TYPES.has(bodyType)) {
        return false;
      }
      const activeTab = this.getActiveTab();
      if (!activeTab) {
        return false;
      }
      const currentBody = activeTab.body ?? { type: 'none', content: '' };
      if (currentBody.type === bodyType) {
        return true;
      }
      const nextTabs = state.tabs.map((tab) =>
        tab.id === state.activeTabId
          ? { ...tab, body: { ...currentBody, type: bodyType } }
          : tab
      );
      setState({ tabs: nextTabs }, 'tabs:updateBodyType');
      return true;
    },

    /**
     * Updates the active request tab's body content text.
     *
     * @param {string} content
     * @returns {boolean}
     */
    setBodyContent(content) {
      if (typeof content !== 'string') {
        return false;
      }
      const activeTab = this.getActiveTab();
      if (!activeTab) {
        return false;
      }
      const currentBody = activeTab.body ?? { type: 'none', content: '' };
      if (currentBody.content === content) {
        return true;
      }
      const nextTabs = state.tabs.map((tab) =>
        tab.id === state.activeTabId
          ? { ...tab, body: { ...currentBody, content } }
          : tab
      );
      setState({ tabs: nextTabs }, 'tabs:updateBodyContent');
      return true;
    },

    /**
     * Sets the active authentication type while preserving previously entered credential fields.
     *
     * @param {'none' | 'bearer' | 'basic' | 'api-key'} authType
     * @returns {boolean}
     */
    setAuthType(authType) {
      if (!VALID_AUTH_TYPES.has(authType)) {
        return false;
      }
      const activeTab = this.getActiveTab();
      if (!activeTab) {
        return false;
      }
      const currentAuth = activeTab.auth ?? { type: 'none' };
      if (currentAuth.type === authType) {
        return true;
      }
      const nextTabs = state.tabs.map((tab) =>
        tab.id === state.activeTabId
          ? { ...tab, auth: { ...currentAuth, type: authType } }
          : tab
      );
      setState({ tabs: nextTabs }, 'tabs:updateAuthType');
      return true;
    },

    /**
     * Updates fields for a specific authentication section ('bearer', 'basic', or 'apiKey')
     * on the active tab without disturbing other auth sections or tabs.
     *
     * @param {'bearer' | 'basic' | 'apiKey'} section
     * @param {object} patch
     * @returns {boolean}
     */
    updateAuthConfig(section, patch) {
      if (!patch || typeof patch !== 'object') {
        return false;
      }
      if (section !== 'bearer' && section !== 'basic' && section !== 'apiKey') {
        return false;
      }

      const activeTab = this.getActiveTab();
      if (!activeTab) {
        return false;
      }

      const currentAuth = activeTab.auth ?? {
        type: 'none',
        bearer: { token: '' },
        basic: { username: '', password: '' },
        apiKey: { key: '', value: '', addTo: 'header' },
      };
      const currentSection = currentAuth[section] ?? {};
      const nextSection = { ...currentSection };

      if (section === 'bearer') {
        if (typeof patch.token === 'string') {
          nextSection.token = patch.token;
        }
      } else if (section === 'basic') {
        if (typeof patch.username === 'string') {
          nextSection.username = patch.username;
        }
        if (typeof patch.password === 'string') {
          nextSection.password = patch.password;
        }
      } else if (section === 'apiKey') {
        if (typeof patch.key === 'string') {
          nextSection.key = patch.key;
        }
        if (typeof patch.value === 'string') {
          nextSection.value = patch.value;
        }
        if (
          typeof patch.addTo === 'string' &&
          VALID_API_KEY_LOCATIONS.has(patch.addTo)
        ) {
          nextSection.addTo = patch.addTo;
        }
      }

      const nextTabs = state.tabs.map((tab) =>
        tab.id === state.activeTabId
          ? {
              ...tab,
              auth: {
                ...currentAuth,
                [section]: nextSection,
              },
            }
          : tab
      );
      setState({ tabs: nextTabs }, 'tabs:updateAuth');
      return true;
    },

    /**
     * Validates and updates one or more request settings on the active tab.
     *
     * @param {object} patch
     * @returns {boolean} True if valid and updated, false if validation fails.
     */
    updateTabSettings(patch) {
      if (!patch || typeof patch !== 'object') {
        return false;
      }

      const activeTab = this.getActiveTab();
      if (!activeTab) {
        return false;
      }

      const currentSettings = activeTab.settings ?? { ...DEFAULT_REQUEST_SETTINGS };
      const nextSettings = { ...currentSettings };

      if ('timeoutSeconds' in patch) {
        const result = validateRequestTimeout(patch.timeoutSeconds);
        if (!result.valid) {
          return false;
        }
        nextSettings.timeoutSeconds = result.value;
      }

      for (const boolKey of [
        'followRedirects',
        'sslVerification',
        'autoFormatJson',
      ]) {
        if (boolKey in patch) {
          if (typeof patch[boolKey] !== 'boolean') {
            return false;
          }
          nextSettings[boolKey] = patch[boolKey];
        }
      }

      const nextTabs = state.tabs.map((tab) =>
        tab.id === state.activeTabId ? { ...tab, settings: nextSettings } : tab
      );
      setState({ tabs: nextTabs }, 'tabs:updateSettings');
      return true;
    },

    /**
     * Resets all request settings on the active tab to secure defaults.
     *
     * @returns {boolean}
     */
    resetTabSettings() {
      const activeTab = this.getActiveTab();
      if (!activeTab) {
        return false;
      }
      const nextTabs = state.tabs.map((tab) =>
        tab.id === state.activeTabId
          ? { ...tab, settings: { ...DEFAULT_REQUEST_SETTINGS } }
          : tab
      );
      setState({ tabs: nextTabs }, 'tabs:resetSettings');
      return true;
    },

    /**
     * Sets the active Response Viewer sub-tab ('pretty', 'raw', 'preview', 'headers') on the active tab.
     *
     * @param {string} responseTab
     * @returns {boolean}
     */
    setActiveResponseTab(responseTab) {
      if (!VALID_RESPONSE_TABS.has(responseTab)) {
        return false;
      }
      const activeTab = this.getActiveTab();
      if (!activeTab || activeTab.activeResponseTab === responseTab) {
        return false;
      }
      const nextTabs = state.tabs.map((tab) =>
        tab.id === state.activeTabId
          ? { ...tab, activeResponseTab: responseTab }
          : tab
      );
      setState({ tabs: nextTabs }, 'tabs:updateResponseTab');
      return true;
    },

    /**
     * Sets the active Response format selector ('json', 'text', 'html') on the active tab.
     *
     * @param {string} format
     * @returns {boolean}
     */
    setResponseFormat(format) {
      if (!VALID_RESPONSE_FORMATS.has(format)) {
        return false;
      }
      const activeTab = this.getActiveTab();
      if (!activeTab || activeTab.responseFormat === format) {
        return false;
      }
      const nextTabs = state.tabs.map((tab) =>
        tab.id === state.activeTabId ? { ...tab, responseFormat: format } : tab
      );
      setState({ tabs: nextTabs }, 'tabs:updateResponseFormat');
      return true;
    },

    /**
     * Sets the loading flag on a specific tab ID without disturbing other tabs.
     *
     * @param {string} tabId
     * @param {boolean} isLoading
     * @returns {boolean}
     */
    setTabLoading(tabId, isLoading) {
      const targetExists = state.tabs.some((tab) => tab.id === tabId);
      if (!targetExists) {
        return false;
      }
      const normalized = Boolean(isLoading);
      const nextTabs = state.tabs.map((tab) =>
        tab.id === tabId ? { ...tab, isLoading: normalized } : tab
      );
      setState({ tabs: nextTabs }, 'tabs:setLoading');
      return true;
    },

    /**
     * Stores an execution response payload on a specific tab ID without disturbing other tabs.
     *
     * @param {string} tabId
     * @param {object} responseData
     * @returns {boolean}
     */
    setTabResponse(tabId, responseData) {
      const targetExists = state.tabs.some((tab) => tab.id === tabId);
      if (!targetExists || !responseData || typeof responseData !== 'object') {
        return false;
      }
      const nextTabs = state.tabs.map((tab) =>
        tab.id === tabId
          ? {
              ...tab,
              isLoading: false,
              error: null,
              response: {
                ...responseData,
                isMock: false,
              },
            }
          : tab
      );
      setState({ tabs: nextTabs }, 'tabs:setResponse');
      return true;
    },

    /**
     * Stores a structured error payload on a specific tab ID without disturbing other tabs.
     *
     * @param {string} tabId
     * @param {{ status?: number, code?: string, message: string }} errorData
     * @returns {boolean}
     */
    setTabError(tabId, errorData) {
      const targetExists = state.tabs.some((tab) => tab.id === tabId);
      if (!targetExists || !errorData || typeof errorData !== 'object') {
        return false;
      }
      const nextTabs = state.tabs.map((tab) =>
        tab.id === tabId
          ? {
              ...tab,
              isLoading: false,
              response: null,
              error: {
                status: Number(errorData.status ?? 0),
                code: String(errorData.code ?? 'EXECUTION_FAILED'),
                message: String(errorData.message ?? 'Request execution failed.'),
              },
            }
          : tab
      );
      setState({ tabs: nextTabs }, 'tabs:setError');
      return true;
    },

    /**
     * Updates the loading flag for history queries.
     *
     * @param {boolean} isLoading
     */
    setHistoryLoading(isLoading) {
      const normalized = Boolean(isLoading);
      if (state.historyLoading === normalized) {
        return;
      }
      setState(
        {
          historyLoading: normalized,
          ...(normalized ? { historyError: null } : {}),
        },
        'history:setLoading'
      );
    },

    /**
     * Stores fetched history items and pagination metadata from GET /api/history.
     *
     * @param {{ items?: object[], pagination?: object }} payload
     */
    setHistoryData(payload) {
      const items = Array.isArray(payload?.items) ? payload.items : [];
      const rawPag =
        payload?.pagination && typeof payload.pagination === 'object'
          ? payload.pagination
          : {};
      const nextPagination = {
        page: Math.max(1, Number(rawPag.page ?? state.historyPagination.page) || 1),
        limit: Math.max(
          1,
          Number(rawPag.limit ?? state.historyPagination.limit) || DEFAULT_HISTORY_LIMIT
        ),
        total: Math.max(0, Number(rawPag.total ?? 0) || 0),
        totalPages: Math.max(0, Number(rawPag.totalPages ?? 0) || 0),
      };
      setState(
        {
          history: items,
          historyPagination: nextPagination,
          historyLoading: false,
          historyError: null,
        },
        'history:setData'
      );
    },

    /**
     * Stores a structured error state for history loading/deleting without disturbing open tabs.
     *
     * @param {{ code?: string, message: string } | null} errorData
     */
    setHistoryError(errorData) {
      setState(
        {
          historyLoading: false,
          historyError: errorData
            ? {
                code: String(errorData.code ?? 'HISTORY_ERROR'),
                message: String(
                  errorData.message ?? 'Failed to load request history.'
                ),
              }
            : null,
        },
        'history:setError'
      );
    },

    /**
     * Highlights the currently inspected/loaded history record ID.
     *
     * @param {number | null} historyId
     */
    setSelectedHistoryId(historyId) {
      const normalized =
        historyId === null || historyId === undefined ? null : Number(historyId);
      if (state.selectedHistoryId === normalized) {
        return;
      }
      setState({ selectedHistoryId: normalized }, 'history:select');
    },

    /**
     * Updates history search/method/status filters and resets to page 1.
     *
     * @param {{ search?: string, method?: string, status?: string }} partialFilters
     */
    setHistoryFilters(partialFilters) {
      if (!partialFilters || typeof partialFilters !== 'object') {
        return;
      }
      const nextFilters = {
        search:
          typeof partialFilters.search === 'string'
            ? partialFilters.search
            : state.historyFilters.search,
        method:
          typeof partialFilters.method === 'string'
            ? partialFilters.method.toUpperCase()
            : state.historyFilters.method,
        status:
          typeof partialFilters.status === 'string'
            ? partialFilters.status
            : state.historyFilters.status,
      };
      setState(
        {
          historyFilters: nextFilters,
          historyPagination: {
            ...state.historyPagination,
            page: 1,
          },
        },
        'history:setFilters'
      );
    },

    /**
     * Clears all history filters and resets to page 1.
     */
    resetHistoryFilters() {
      setState(
        {
          historyFilters: { search: '', method: '', status: '' },
          historyPagination: {
            ...state.historyPagination,
            page: 1,
          },
        },
        'history:resetFilters'
      );
    },

    /**
     * Updates the current history pagination page.
     *
     * @param {number} page
     * @returns {boolean}
     */
    setHistoryPage(page) {
      const parsed = Number(page);
      if (!Number.isInteger(parsed) || parsed < 1) {
        return false;
      }
      if (parsed === state.historyPagination.page) {
        return false;
      }
      setState(
        {
          historyPagination: {
            ...state.historyPagination,
            page: parsed,
          },
        },
        'history:setPage'
      );
      return true;
    },

    /**
     * Triggers subscribers (history component) to re-fetch history from the backend.
     *
     * @param {{ resetPage?: boolean }} [options]
     */
    requestHistoryRefresh({ resetPage = false } = {}) {
      setState(
        {
          historyRefreshVersion: state.historyRefreshVersion + 1,
          ...(resetPage
            ? {
                historyPagination: {
                  ...state.historyPagination,
                  page: 1,
                },
              }
            : {}),
        },
        'history:refreshRequested'
      );
    },

    /**
     * Opens a new request tab populated with redacted-safe data from a history record.
     * Never overwrites existing open request tabs and never recovers secrets.
     *
     * @param {object} historyEntry
     * @returns {object | null} Newly created request tab, or null if invalid entry.
     */
    openTabFromHistory(historyEntry) {
      if (!historyEntry || typeof historyEntry !== 'object') {
        return null;
      }
      const tabNumber = nextTabNumber++;
      const newTab = buildTabFromHistoryEntry(`tab-${tabNumber}`, historyEntry);
      const numericId = Number(historyEntry.id);
      setState(
        {
          tabs: [...state.tabs, newTab],
          activeTabId: newTab.id,
          activeView: 'home',
          isMobileSidebarOpen: false,
          selectedHistoryId: Number.isFinite(numericId)
            ? numericId
            : state.selectedHistoryId,
        },
        'tabs:openFromHistory'
      );
      return newTab;
    },
  };
}

export const store = createStore();
