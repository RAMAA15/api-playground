/**
 * sampleData.js
 * Realistic mock/sample data for the frontend-only phase of API Playground.
 *
 * IMPORTANT: All responses, status codes, and latency metrics defined here are
 * simulated client-side placeholders and must always be surfaced as mock data.
 */

export const SUPPORTED_METHODS = Object.freeze([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
]);

export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'dark',
  activeView: 'home',
});

export const REQUEST_TIMEOUT_MIN = 1;
export const REQUEST_TIMEOUT_MAX = 120;

export const DEFAULT_REQUEST_SETTINGS = Object.freeze({
  timeoutSeconds: 30,
  followRedirects: true,
  sslVerification: true,
  autoFormatJson: true,
});

export const SAMPLE_RESPONSES = Object.freeze({
  'GET /users/1': {
    isMock: true,
    status: 200,
    statusText: 'OK',
    simulatedLatencyMs: 248,
    sampleSizeBytes: 482,
    contentType: 'application/json',
    body: {
      id: 1,
      name: 'Leanne Graham',
      username: 'Bret',
      email: 'Sincere@example.com',
      phone: '1-770-736-8031',
      website: 'hildegard.org',
    },
  },
  'POST /posts': {
    isMock: true,
    status: 201,
    statusText: 'Created',
    simulatedLatencyMs: 320,
    sampleSizeBytes: 164,
    contentType: 'application/json',
    body: {
      id: 101,
      title: 'API Playground Sample Post',
      body: 'Simulated creation payload for testing POST requests.',
      userId: 1,
    },
  },
  'GET /posts/1': {
    isMock: true,
    status: 200,
    statusText: 'OK',
    simulatedLatencyMs: 180,
    sampleSizeBytes: 292,
    contentType: 'application/json',
    body: {
      userId: 1,
      id: 1,
      title: 'sunt aut facere repellat provident occaecati excepturi',
      body: 'quia et suscipit suscipit recusandae consequuntur expedita et cum',
    },
  },
  'DELETE /posts/1': {
    isMock: true,
    status: 200,
    statusText: 'OK',
    simulatedLatencyMs: 210,
    sampleSizeBytes: 2,
    contentType: 'application/json',
    body: {},
  },
});

export const SAMPLE_HISTORY = Object.freeze([
  {
    id: 'sample-1',
    isMock: true,
    method: 'GET',
    url: 'https://jsonplaceholder.typicode.com/users/1',
    path: '/users/1',
    status: 200,
    statusText: 'OK',
    simulatedLatencyMs: 248,
    relativeTimeLabel: '2m ago',
    responseKey: 'GET /users/1',
  },
  {
    id: 'sample-2',
    isMock: true,
    method: 'POST',
    url: 'https://jsonplaceholder.typicode.com/posts',
    path: '/posts',
    status: 201,
    statusText: 'Created',
    simulatedLatencyMs: 320,
    relativeTimeLabel: '5m ago',
    responseKey: 'POST /posts',
  },
  {
    id: 'sample-3',
    isMock: true,
    method: 'GET',
    url: 'https://jsonplaceholder.typicode.com/posts/1',
    path: '/posts/1',
    status: 200,
    statusText: 'OK',
    simulatedLatencyMs: 180,
    relativeTimeLabel: '7m ago',
    responseKey: 'GET /posts/1',
  },
  {
    id: 'sample-4',
    isMock: true,
    method: 'DELETE',
    url: 'https://jsonplaceholder.typicode.com/posts/1',
    path: '/posts/1',
    status: 200,
    statusText: 'OK',
    simulatedLatencyMs: 210,
    relativeTimeLabel: '10m ago',
    responseKey: 'DELETE /posts/1',
  },
]);

export const SAMPLE_COLLECTIONS = Object.freeze([
  {
    id: 'col-demo',
    name: 'JSONPlaceholder Demo',
    description: 'Starter mock endpoints for exploring GET, POST, and DELETE requests.',
    requests: [
      {
        id: 'req-user-1',
        name: 'Get User Profile',
        method: 'GET',
        url: 'https://jsonplaceholder.typicode.com/users/1',
      },
      {
        id: 'req-create-post',
        name: 'Create Sample Post',
        method: 'POST',
        url: 'https://jsonplaceholder.typicode.com/posts',
      },
      {
        id: 'req-delete-post',
        name: 'Delete Sample Post',
        method: 'DELETE',
        url: 'https://jsonplaceholder.typicode.com/posts/1',
      },
    ],
  },
]);

export const SAMPLE_ENVIRONMENTS = Object.freeze([
  {
    id: 'env-mock',
    name: 'Mock Preview',
    variables: [
      { key: 'BASE_URL', value: 'https://jsonplaceholder.typicode.com' },
      { key: 'DEFAULT_ACCEPT', value: 'application/json' },
    ],
  },
]);

/**
 * Creates a fresh request tab object initialized with safe default values.
 *
 * @param {string} [id='tab-1'] - Unique tab identifier.
 * @param {string} [title='New Request'] - Display label for the tab.
 * @param {object} [options] - Creation options.
 * @param {boolean} [options.blank=false] - When true, starts with an empty URL and no preloaded mock response.
 * @returns {object} New mutable request tab state object.
 */
export function createDefaultTab(
  id = 'tab-1',
  title = 'New Request',
  { blank = false } = {}
) {
  const defaultResponse = SAMPLE_RESPONSES['GET /users/1'];

  return {
    id,
    title,
    method: 'GET',
    url: blank ? '' : 'https://jsonplaceholder.typicode.com/users/1',
    activeConfigTab: 'headers',
    activeResponseTab: 'pretty',
    responseFormat: 'json',
    headers: [
      {
        id: 'hdr-1',
        key: 'Accept',
        value: 'application/json',
        enabled: true,
      },
    ],
    params: [],
    body: {
      type: 'none',
      content: '',
    },
    auth: {
      type: 'none',
      bearer: {
        token: '',
      },
      basic: {
        username: '',
        password: '',
      },
      apiKey: {
        key: '',
        value: '',
        addTo: 'header',
      },
    },
    settings: { ...DEFAULT_REQUEST_SETTINGS },
    isLoading: false,
    error: null,
    response: blank
      ? null
      : {
          ...defaultResponse,
          body: JSON.stringify(defaultResponse.body, null, 2),
          parsedBody: structuredCloneData(defaultResponse.body),
          isJson: true,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
          },
          responseTimeMs: defaultResponse.simulatedLatencyMs,
          responseSizeBytes: defaultResponse.sampleSizeBytes,
        },
  };
}

/**
 * Deep-clones plain JSON-compatible sample objects without external libraries.
 *
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function structuredCloneData(value) {
  if (typeof globalThis.structuredClone === 'function') {
    return globalThis.structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}
