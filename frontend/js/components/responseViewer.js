/**
 * responseViewer.js
 * Manages Response Info metadata and Response Body Viewer:
 * - Status badge, response time, response size, and Mock vs Live labeling
 * - Pretty (syntax-highlighted, respecting autoFormatJson), Raw, Preview, and Headers tabs
 * - Structured loading, empty, and error states per request tab
 * - Accessible tab keyboard navigation and clipboard copy
 */

import { DEFAULT_REQUEST_SETTINGS } from '../data/sampleData.js';
import {
  buildHighlightedJsonFragment,
  formatBytes,
  formatDuration,
  validateJsonText,
} from '../utils/formatters.js';

const STATUS_BADGE_CLASSES = [
  'status-success',
  'status-warning',
  'status-error',
  'status-info',
];

/**
 * Maps an HTTP status code to a semantic badge CSS class.
 *
 * @param {number} status
 * @returns {string}
 */
function getStatusBadgeClass(status) {
  if (status >= 200 && status < 300) {
    return 'status-success';
  }
  if (status >= 300 && status < 400) {
    return 'status-info';
  }
  if (status >= 400 && status < 500) {
    return 'status-warning';
  }
  return 'status-error';
}

/**
 * Renders line numbers matching the number of lines in displayed text.
 *
 * @param {HTMLElement | null} lineNumbersEl
 * @param {string} text
 */
function renderLineNumbers(lineNumbersEl, text) {
  if (!lineNumbersEl) {
    return;
  }
  const lineCount = text ? text.split('\n').length : 1;
  const fragment = document.createDocumentFragment();

  for (let i = 1; i <= lineCount; i += 1) {
    const li = document.createElement('li');
    li.textContent = String(i);
    fragment.append(li);
  }

  lineNumbersEl.replaceChildren(fragment);
}

/**
 * Renders response headers safely into `#response-headers-body`.
 *
 * @param {HTMLElement | null} tbodyEl
 * @param {HTMLButtonElement | null} headersTabBtn
 * @param {Record<string, string> | null | undefined} headersObj
 */
function renderResponseHeaders(tbodyEl, headersTabBtn, headersObj) {
  const entries =
    headersObj && typeof headersObj === 'object' ? Object.entries(headersObj) : [];

  if (headersTabBtn) {
    headersTabBtn.textContent =
      entries.length > 0 ? `Headers (${entries.length})` : 'Headers';
  }

  if (!tbodyEl) {
    return;
  }

  if (entries.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 2;
    td.className = 'kv-empty-cell';
    td.textContent = 'No response headers available.';
    tr.append(td);
    tbodyEl.replaceChildren(tr);
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const [key, value] of entries) {
    const tr = document.createElement('tr');

    const keyCell = document.createElement('td');
    keyCell.className = 'response-header-key';
    keyCell.textContent = String(key);

    const valCell = document.createElement('td');
    valCell.className = 'response-header-val';
    valCell.textContent = String(value);

    tr.append(keyCell, valCell);
    fragment.append(tr);
  }

  tbodyEl.replaceChildren(fragment);
}

/**
 * Renders active tab state inside the Response Body Viewer tablist.
 *
 * @param {HTMLButtonElement[]} tabButtons
 * @param {HTMLElement[]} tabPanels
 * @param {string} activeResponseTab
 */
function renderResponseTabs(tabButtons, tabPanels, activeResponseTab) {
  for (const button of tabButtons) {
    const isActive = button.dataset.responseTab === activeResponseTab;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-selected', String(isActive));
    button.tabIndex = isActive ? 0 : -1;
  }

  for (const panel of tabPanels) {
    const controlledBy = panel.getAttribute('aria-labelledby');
    const matchingBtn = tabButtons.find((btn) => btn.id === controlledBy);
    const isActive = matchingBtn?.dataset.responseTab === activeResponseTab;
    panel.classList.toggle('is-active', isActive);
    panel.hidden = !isActive;
  }
}

/**
 * Resolves the Pretty, Raw, and Preview display strings from a response payload,
 * respecting the tab's `autoFormatJson` setting.
 *
 * @param {object} response
 * @param {boolean} autoFormatJson
 * @param {string} selectedFormat
 * @returns {{ prettyText: string, rawText: string, highlightJson: boolean }}
 */
function resolveDisplayBodies(response, autoFormatJson, selectedFormat) {
  const rawBody =
    typeof response.body === 'string'
      ? response.body
      : JSON.stringify(response.body ?? '');

  if (selectedFormat === 'text' || selectedFormat === 'html') {
    return {
      prettyText: rawBody,
      rawText: rawBody,
      highlightJson: false,
    };
  }

  let parsed = response.parsedBody ?? null;
  let isValidJson = Boolean(response.isJson && parsed !== null);

  if (!isValidJson && rawBody.trim()) {
    const validation = validateJsonText(rawBody);
    if (validation.valid && !validation.isEmpty) {
      isValidJson = true;
      parsed = validation.parsed;
    }
  }

  if (isValidJson) {
    const prettyText = autoFormatJson
      ? JSON.stringify(parsed, null, 2)
      : rawBody;
    return {
      prettyText,
      rawText: rawBody,
      highlightJson: true,
    };
  }

  return {
    prettyText: rawBody,
    rawText: rawBody,
    highlightJson: false,
  };
}

/**
 * Initializes the Response Info card and Response Body Viewer synchronized with store.js.
 *
 * @param {object} store - Centralized application store.
 * @returns {() => void} Cleanup function to detach listeners and subscription.
 */
export function initResponseViewer(store) {
  const infoPanelEl = document.getElementById('response-info-panel');
  const mockBadgeEl = document.getElementById('response-mock-badge');
  const statusBadgeEl = document.getElementById('response-status-badge');
  const timeLabelEl = document.getElementById('response-time-label');
  const timeValueEl = document.getElementById('response-time');
  const sizeLabelEl = document.getElementById('response-size-label');
  const sizeValueEl = document.getElementById('response-size');
  const noteEl = document.getElementById('response-simulation-note');

  const viewerPanelEl = document.getElementById('response-viewer-panel');
  const tabListEl = viewerPanelEl?.querySelector('[role="tablist"]') ?? null;
  const tabButtons = tabListEl
    ? Array.from(tabListEl.querySelectorAll('[role="tab"][data-response-tab]'))
    : [];
  const tabPanels = viewerPanelEl
    ? Array.from(viewerPanelEl.querySelectorAll('[role="tabpanel"]'))
    : [];
  const headersTabBtn = document.getElementById('response-tab-headers');

  const formatSelectEl = document.getElementById('response-format-select');
  const copyBtnEl = document.getElementById('copy-response-btn');
  const copyFeedbackEl = document.getElementById('copy-feedback');

  const lineNumbersEl = document.getElementById('response-line-numbers');
  const prettyCodeEl = document.getElementById('response-code-pretty');
  const rawCodeEl = document.getElementById('response-code-raw');
  const previewEl = document.getElementById('response-preview-content');
  const headersBodyEl = document.getElementById('response-headers-body');

  let currentCopyText = '';

  const setStatusBadge = (text, styleClass) => {
    if (!statusBadgeEl) {
      return;
    }
    statusBadgeEl.classList.remove(...STATUS_BADGE_CLASSES);
    statusBadgeEl.classList.add(styleClass);
    statusBadgeEl.textContent = text;
  };

  const renderCodeDisplays = (prettyText, rawText, highlightJson, previewText) => {
    currentCopyText = prettyText || rawText || '';

    if (prettyCodeEl) {
      if (highlightJson) {
        prettyCodeEl.replaceChildren(buildHighlightedJsonFragment(prettyText));
      } else {
        prettyCodeEl.textContent = prettyText;
      }
    }
    renderLineNumbers(lineNumbersEl, prettyText);

    if (rawCodeEl) {
      rawCodeEl.textContent = rawText;
    }

    if (previewEl) {
      previewEl.textContent = previewText;
    }
  };

  const renderTabResponse = (tab) => {
    if (!tab) {
      return;
    }

    const activeResponseTab = tab.activeResponseTab ?? 'pretty';
    const selectedFormat = tab.responseFormat ?? 'json';
    renderResponseTabs(tabButtons, tabPanels, activeResponseTab);

    if (formatSelectEl && formatSelectEl.value !== selectedFormat) {
      formatSelectEl.value = selectedFormat;
    }

    if (tab.isLoading) {
      if (infoPanelEl) {
        infoPanelEl.setAttribute('aria-busy', 'true');
      }
      if (mockBadgeEl) {
        mockBadgeEl.hidden = true;
      }
      setStatusBadge('Sending...', 'status-info');
      if (timeLabelEl) {
        timeLabelEl.textContent = 'Time:';
      }
      if (timeValueEl) {
        timeValueEl.textContent = '...';
      }
      if (sizeLabelEl) {
        sizeLabelEl.textContent = 'Size:';
      }
      if (sizeValueEl) {
        sizeValueEl.textContent = '...';
      }
      if (noteEl) {
        noteEl.textContent = 'Executing request via API Playground backend...';
      }

      renderCodeDisplays(
        'Executing request...',
        'Executing request...',
        false,
        'Executing request...'
      );
      renderResponseHeaders(headersBodyEl, headersTabBtn, null);
      return;
    }

    if (infoPanelEl) {
      infoPanelEl.removeAttribute('aria-busy');
    }

    if (tab.error) {
      if (mockBadgeEl) {
        mockBadgeEl.hidden = true;
      }
      const errStatus = Number(tab.error.status ?? 0);
      const errCode = tab.error.code || 'ERROR';
      const errMessage = tab.error.message || 'Request failed.';
      const badgeLabel = errStatus > 0 ? `${errStatus} ${errCode}` : errCode;

      setStatusBadge(badgeLabel, 'status-error');
      if (timeLabelEl) {
        timeLabelEl.textContent = 'Time:';
      }
      if (timeValueEl) {
        timeValueEl.textContent = '—';
      }
      if (sizeLabelEl) {
        sizeLabelEl.textContent = 'Size:';
      }
      if (sizeValueEl) {
        sizeValueEl.textContent = '—';
      }
      if (noteEl) {
        noteEl.textContent = errMessage;
      }

      const errorPayloadText = JSON.stringify(
        {
          error: errMessage,
          code: errCode,
          ...(errStatus > 0 ? { status: errStatus } : {}),
        },
        null,
        2
      );
      renderCodeDisplays(
        errorPayloadText,
        errorPayloadText,
        true,
        `${badgeLabel}: ${errMessage}`
      );
      renderResponseHeaders(headersBodyEl, headersTabBtn, null);
      return;
    }

    if (!tab.response) {
      if (mockBadgeEl) {
        mockBadgeEl.hidden = true;
      }
      setStatusBadge('Ready', 'status-info');
      if (timeLabelEl) {
        timeLabelEl.textContent = 'Time:';
      }
      if (timeValueEl) {
        timeValueEl.textContent = '0 ms';
      }
      if (sizeLabelEl) {
        sizeLabelEl.textContent = 'Size:';
      }
      if (sizeValueEl) {
        sizeValueEl.textContent = '0 B';
      }
      if (noteEl) {
        noteEl.textContent =
          'Enter an HTTP or HTTPS URL and click Send to execute a request.';
      }

      const idleText = 'No response yet. Click Send to execute this request.';
      renderCodeDisplays(idleText, '', false, idleText);
      renderResponseHeaders(headersBodyEl, headersTabBtn, null);
      return;
    }

    const res = tab.response;
    const isMock = res.isMock === true;
    const status = Number(res.status ?? 200);
    const statusText = res.statusText ? ` ${res.statusText}` : '';
    const elapsedMs = Number(res.responseTimeMs ?? res.simulatedLatencyMs ?? 0);
    const sizeBytes = Number(res.responseSizeBytes ?? res.sampleSizeBytes ?? 0);

    if (mockBadgeEl) {
      mockBadgeEl.hidden = !isMock;
    }
    setStatusBadge(`${status}${statusText}`, getStatusBadgeClass(status));

    if (timeLabelEl) {
      timeLabelEl.textContent = isMock ? 'Simulated Time:' : 'Time:';
    }
    if (timeValueEl) {
      timeValueEl.textContent = formatDuration(elapsedMs);
    }
    if (sizeLabelEl) {
      sizeLabelEl.textContent = isMock ? 'Sample Size:' : 'Size:';
    }
    if (sizeValueEl) {
      sizeValueEl.textContent = formatBytes(sizeBytes);
    }
    if (noteEl) {
      if (isMock) {
        noteEl.textContent =
          'Simulated preview response from sample dataset — not a live network request.';
      } else if (res.isHistorySnapshot === true) {
        noteEl.textContent = 'Recorded response loaded from Request History.';
      } else {
        noteEl.textContent = 'Live response received from API Playground backend.';
      }
    }

    const autoFormatJson =
      (tab.settings ?? DEFAULT_REQUEST_SETTINGS).autoFormatJson !== false;
    const { prettyText, rawText, highlightJson } = resolveDisplayBodies(
      res,
      autoFormatJson,
      selectedFormat
    );

    const previewText =
      rawText || '(Empty response body)';
    renderCodeDisplays(prettyText, rawText, highlightJson, previewText);
    renderResponseHeaders(headersBodyEl, headersTabBtn, res.headers);
  };

  const handleTabClick = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const tabBtn = target.closest('[role="tab"][data-response-tab]');
    if (tabBtn instanceof HTMLElement && tabBtn.dataset.responseTab) {
      store.setActiveResponseTab(tabBtn.dataset.responseTab);
    }
  };

  const handleTabKeyDown = (event) => {
    if (tabButtons.length === 0) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const currentBtn = target.closest('[role="tab"][data-response-tab]');
    if (!currentBtn) {
      return;
    }

    const currentIndex = tabButtons.indexOf(currentBtn);
    if (currentIndex === -1) {
      return;
    }

    let nextIndex = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % tabButtons.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + tabButtons.length) % tabButtons.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = tabButtons.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const nextBtn = tabButtons[nextIndex];
      const nextTabName = nextBtn.dataset.responseTab;
      if (nextTabName) {
        store.setActiveResponseTab(nextTabName);
        nextBtn.focus();
      }
    }
  };

  const handleFormatChange = (event) => {
    const target = event.currentTarget;
    if (target instanceof HTMLSelectElement) {
      store.setResponseFormat(target.value);
    }
  };

  const handleCopyClick = async () => {
    if (!currentCopyText) {
      if (copyFeedbackEl) {
        copyFeedbackEl.textContent = 'Nothing to copy.';
      }
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentCopyText);
      }
      if (copyFeedbackEl) {
        copyFeedbackEl.textContent = 'Response copied to clipboard.';
      }
      if (copyBtnEl) {
        copyBtnEl.title = 'Copied!';
        setTimeout(() => {
          copyBtnEl.title = 'Copy response';
        }, 1500);
      }
    } catch {
      if (copyFeedbackEl) {
        copyFeedbackEl.textContent = 'Unable to copy response.';
      }
    }
  };

  if (tabListEl) {
    tabListEl.addEventListener('click', handleTabClick);
    tabListEl.addEventListener('keydown', handleTabKeyDown);
  }
  if (formatSelectEl) {
    formatSelectEl.addEventListener('change', handleFormatChange);
  }
  if (copyBtnEl) {
    copyBtnEl.addEventListener('click', handleCopyClick);
  }

  renderTabResponse(store.getActiveTab());

  const unsubscribe = store.subscribe((nextState, prevState) => {
    const nextTab = nextState.tabs.find((t) => t.id === nextState.activeTabId);
    const prevTab = prevState.tabs.find((t) => t.id === prevState.activeTabId);

    if (nextState.activeTabId !== prevState.activeTabId) {
      renderTabResponse(nextTab);
      return;
    }

    if (
      nextTab?.isLoading !== prevTab?.isLoading ||
      nextTab?.response !== prevTab?.response ||
      nextTab?.error !== prevTab?.error ||
      nextTab?.activeResponseTab !== prevTab?.activeResponseTab ||
      nextTab?.responseFormat !== prevTab?.responseFormat ||
      nextTab?.settings?.autoFormatJson !== prevTab?.settings?.autoFormatJson
    ) {
      renderTabResponse(nextTab);
    }
  });

  return () => {
    unsubscribe();
    if (tabListEl) {
      tabListEl.removeEventListener('click', handleTabClick);
      tabListEl.removeEventListener('keydown', handleTabKeyDown);
    }
    if (formatSelectEl) {
      formatSelectEl.removeEventListener('change', handleFormatChange);
    }
    if (copyBtnEl) {
      copyBtnEl.removeEventListener('click', handleCopyClick);
    }
  };
}
