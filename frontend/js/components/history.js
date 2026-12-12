/**
 * history.js
 * Manages live Request History integration in both:
 * - The Home workbench Request History panel (#history-list)
 * - The dedicated History sidebar view (#view-history)
 *
 * Features: GET /api/history loading, search/method/status filters, pagination,
 * individual loading into a new request tab without overwriting active tabs,
 * accessible inline delete confirmation via DELETE /api/history/<id>,
 * and live refresh after request executions.
 */

import {
  deleteHistoryEntry,
  fetchHistoryEntry,
  fetchHistoryList,
} from '../services/apiClient.js';
import {
  formatBytes,
  formatDuration,
  formatFullTimestamp,
  formatRelativeTimestamp,
} from '../utils/formatters.js';

const SEARCH_DEBOUNCE_MS = 250;

/**
 * Extracts a concise path + query summary from a full URL string.
 *
 * @param {string} rawUrl
 * @returns {string}
 */
function getUrlDisplayPath(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return '/';
  }
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.pathname || '/'}${parsed.search || ''}`;
  } catch {
    return rawUrl;
  }
}

/**
 * Maps an HTTP method to a semantic indicator dot CSS class.
 *
 * @param {string} method
 * @returns {string}
 */
function getMethodDotClass(method) {
  const normalized = String(method ?? 'GET').toLowerCase();
  if (['get', 'post', 'put', 'patch', 'delete'].includes(normalized)) {
    return `dot-${normalized}`;
  }
  return 'dot-get';
}

/**
 * Derives human-readable status text and semantic CSS classes from a history item.
 *
 * @param {object} entry
 * @returns {{ label: string, metaClass: string, badgeClass: string }}
 */
function getStatusPresentation(entry) {
  if (typeof entry?.errorCode === 'string' && entry.errorCode) {
    return {
      label: entry.errorCode,
      metaClass: 'meta-error',
      badgeClass: 'status-error',
    };
  }

  const statusNum = Number(entry?.responseStatus);
  if (Number.isFinite(statusNum) && statusNum > 0) {
    const statusText = entry.responseStatusText
      ? ` ${entry.responseStatusText}`
      : '';
    if (statusNum >= 200 && statusNum < 300) {
      return {
        label: `${statusNum}${statusText}`,
        metaClass: '',
        badgeClass: 'status-success',
      };
    }
    if (statusNum >= 300 && statusNum < 400) {
      return {
        label: `${statusNum}${statusText}`,
        metaClass: 'meta-info',
        badgeClass: 'status-info',
      };
    }
    if (statusNum >= 400 && statusNum < 500) {
      return {
        label: `${statusNum}${statusText}`,
        metaClass: 'meta-warning',
        badgeClass: 'status-warning',
      };
    }
    return {
      label: `${statusNum}${statusText}`,
      metaClass: 'meta-error',
      badgeClass: 'status-error',
    };
  }

  return {
    label: 'Recorded',
    metaClass: 'meta-info',
    badgeClass: 'status-info',
  };
}

/**
 * Checks whether any history filter is currently active.
 *
 * @param {{ search?: string, method?: string, status?: string } | undefined} filters
 * @returns {boolean}
 */
function hasActiveFilters(filters) {
  if (!filters) {
    return false;
  }
  return Boolean(
    String(filters.search ?? '').trim() ||
      String(filters.method ?? '').trim() ||
      String(filters.status ?? '').trim()
  );
}

/**
 * Builds a single compact history list item for the Home workbench panel.
 * Uses sibling buttons (never nested buttons) for load and delete actions.
 *
 * @param {object} entry
 * @param {boolean} isSelected
 * @param {boolean} isBusy
 * @returns {HTMLLIElement}
 */
function createWorkbenchHistoryItem(entry, isSelected, isBusy) {
  const li = document.createElement('li');
  li.className = isSelected ? 'history-item is-selected' : 'history-item';

  const row = document.createElement('div');
  row.className = 'history-item-row';

  const method = String(entry.method ?? 'GET').toUpperCase();
  const displayPath = getUrlDisplayPath(entry.url);
  const statusInfo = getStatusPresentation(entry);
  const timeDisplay =
    entry.responseTimeMs !== null &&
    entry.responseTimeMs !== undefined &&
    Number.isFinite(Number(entry.responseTimeMs))
      ? formatDuration(Number(entry.responseTimeMs))
      : '—';

  const loadBtn = document.createElement('button');
  loadBtn.type = 'button';
  loadBtn.className = 'history-item-btn';
  loadBtn.dataset.historyAction = 'load';
  loadBtn.dataset.historyId = String(entry.id);
  loadBtn.disabled = isBusy;
  loadBtn.title = `Open ${method} ${entry.url} in a new request tab`;

  const topSpan = document.createElement('span');
  topSpan.className = 'history-item-top';

  const endpointSpan = document.createElement('span');
  endpointSpan.className = 'history-endpoint';

  const dotSpan = document.createElement('span');
  dotSpan.className = `method-dot ${getMethodDotClass(method)}`;
  dotSpan.setAttribute('aria-hidden', 'true');

  const methodSpan = document.createElement('span');
  methodSpan.className = 'history-method';
  methodSpan.textContent = method;

  const pathSpan = document.createElement('span');
  pathSpan.className = 'history-path';
  pathSpan.textContent = displayPath;

  endpointSpan.append(dotSpan, methodSpan, pathSpan);

  const ageSpan = document.createElement('span');
  ageSpan.className = 'history-age';
  ageSpan.textContent = formatRelativeTimestamp(entry.createdAt);
  ageSpan.title = formatFullTimestamp(entry.createdAt);

  topSpan.append(endpointSpan, ageSpan);

  const metaSpan = document.createElement('span');
  metaSpan.className = statusInfo.metaClass
    ? `history-item-meta ${statusInfo.metaClass}`
    : 'history-item-meta';
  metaSpan.textContent = `${statusInfo.label} • ${timeDisplay}`;

  loadBtn.append(topSpan, metaSpan);

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'history-item-delete-btn';
  deleteBtn.dataset.historyAction = 'delete';
  deleteBtn.dataset.historyId = String(entry.id);
  deleteBtn.disabled = isBusy;
  deleteBtn.setAttribute('aria-label', `Delete ${method} ${displayPath} from history`);
  deleteBtn.title = 'Delete history entry';
  deleteBtn.textContent = '×';

  row.append(loadBtn, deleteBtn);
  li.append(row);
  return li;
}

/**
 * Builds a detailed history card for the full History sidebar view.
 *
 * @param {object} entry
 * @param {boolean} isSelected
 * @param {boolean} isBusy
 * @returns {HTMLLIElement}
 */
function createFullHistoryCard(entry, isSelected, isBusy) {
  const li = document.createElement('li');
  li.className = isSelected ? 'history-full-card is-selected' : 'history-full-card';

  const method = String(entry.method ?? 'GET').toUpperCase();
  const statusInfo = getStatusPresentation(entry);

  const mainDiv = document.createElement('div');
  mainDiv.className = 'history-full-main';

  const topDiv = document.createElement('div');
  topDiv.className = 'history-full-top';

  const dotSpan = document.createElement('span');
  dotSpan.className = `method-dot ${getMethodDotClass(method)}`;
  dotSpan.setAttribute('aria-hidden', 'true');

  const methodSpan = document.createElement('span');
  methodSpan.className = 'history-method';
  methodSpan.textContent = method;

  const urlSpan = document.createElement('span');
  urlSpan.className = 'history-full-url';
  urlSpan.textContent = String(entry.url ?? '');
  urlSpan.title = String(entry.url ?? '');

  const badgeSpan = document.createElement('span');
  badgeSpan.className = `status-badge ${statusInfo.badgeClass}`;
  badgeSpan.textContent = statusInfo.label;

  topDiv.append(dotSpan, methodSpan, urlSpan, badgeSpan);

  const metaDiv = document.createElement('div');
  metaDiv.className = 'history-full-meta';

  const timeItem = document.createElement('span');
  timeItem.textContent = `Time: ${
    entry.responseTimeMs !== null &&
    entry.responseTimeMs !== undefined &&
    Number.isFinite(Number(entry.responseTimeMs))
      ? formatDuration(Number(entry.responseTimeMs))
      : '—'
  }`;

  const sizeItem = document.createElement('span');
  sizeItem.textContent = `Size: ${
    entry.responseSizeBytes !== null &&
    entry.responseSizeBytes !== undefined &&
    Number.isFinite(Number(entry.responseSizeBytes))
      ? formatBytes(Number(entry.responseSizeBytes))
      : '—'
  }`;

  const authItem = document.createElement('span');
  authItem.textContent = `Auth: ${String(entry.authType ?? 'none')}`;

  const timestampItem = document.createElement('span');
  timestampItem.textContent = `${formatRelativeTimestamp(entry.createdAt)} (${formatFullTimestamp(entry.createdAt)})`;

  metaDiv.append(timeItem, sizeItem, authItem, timestampItem);

  if (typeof entry?.errorMessage === 'string' && entry.errorMessage) {
    const errText = document.createElement('span');
    errText.className = 'muted-note';
    errText.textContent = entry.errorMessage;
    metaDiv.append(errText);
  }

  mainDiv.append(topDiv, metaDiv);

  const actionsDiv = document.createElement('div');
  actionsDiv.className = 'history-full-actions';

  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'btn-outline-sm';
  openBtn.dataset.historyAction = 'load';
  openBtn.dataset.historyId = String(entry.id);
  openBtn.disabled = isBusy;
  openBtn.setAttribute('aria-label', `Open ${method} ${entry.url} in a new request tab`);
  openBtn.textContent = 'Open in Tab';

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'btn-ghost-sm';
  deleteBtn.dataset.historyAction = 'delete';
  deleteBtn.dataset.historyId = String(entry.id);
  deleteBtn.disabled = isBusy;
  deleteBtn.setAttribute('aria-label', `Delete ${method} ${entry.url} from history`);
  deleteBtn.textContent = 'Delete';

  actionsDiv.append(openBtn, deleteBtn);
  li.append(mainDiv, actionsDiv);
  return li;
}

/**
 * Creates a safe state item (loading, empty, or error with optional action button).
 *
 * @param {string} message
 * @param {{ buttonLabel?: string, buttonAction?: string }} [action]
 * @returns {HTMLLIElement}
 */
function createStateListItem(message, action) {
  const li = document.createElement('li');
  li.className = 'history-state-item';

  const p = document.createElement('p');
  p.textContent = message;
  li.append(p);

  if (action?.buttonLabel && action?.buttonAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-outline-sm';
    btn.dataset.historyStateAction = action.buttonAction;
    btn.textContent = action.buttonLabel;
    li.append(btn);
  }

  return li;
}

/**
 * Renders the feedback / confirmation banner inside a target feedback container.
 *
 * @param {HTMLElement | null} containerEl
 * @param {{
 *   pendingDelete: { id: number, label: string, source: string } | null,
 *   deletingId: number | null,
 *   notice: { kind: string, message: string } | null,
 *   error: { code?: string, message: string } | null,
 *   targetSource: 'workbench' | 'view',
 * }} feedbackState
 */
function renderFeedbackBanner(
  containerEl,
  { pendingDelete, deletingId, notice, error, targetSource }
) {
  if (!containerEl) {
    return;
  }

  containerEl.classList.remove('is-error', 'is-warning', 'is-success');

  if (pendingDelete && pendingDelete.source === targetSource) {
    containerEl.classList.add('is-warning');
    containerEl.setAttribute('role', 'alert');

    const msgSpan = document.createElement('span');
    msgSpan.textContent = `Delete "${pendingDelete.label}" from history? This cannot be undone.`;

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'history-feedback-actions';

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'history-confirm-btn';
    confirmBtn.dataset.historyFeedbackAction = 'confirm-delete';
    confirmBtn.disabled = deletingId !== null;
    confirmBtn.textContent =
      deletingId === pendingDelete.id ? 'Deleting...' : 'Confirm Delete';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn-ghost-sm';
    cancelBtn.dataset.historyFeedbackAction = 'cancel-delete';
    cancelBtn.disabled = deletingId !== null;
    cancelBtn.textContent = 'Cancel';

    actionsDiv.append(confirmBtn, cancelBtn);
    containerEl.replaceChildren(msgSpan, actionsDiv);
    containerEl.hidden = false;
    return;
  }

  if (error) {
    containerEl.classList.add('is-error');
    containerEl.setAttribute('role', 'alert');

    const msgSpan = document.createElement('span');
    msgSpan.textContent = error.message;

    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'history-feedback-actions';

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn-outline-sm';
    retryBtn.dataset.historyFeedbackAction = 'retry';
    retryBtn.textContent = 'Retry';

    actionsDiv.append(retryBtn);
    containerEl.replaceChildren(msgSpan, actionsDiv);
    containerEl.hidden = false;
    return;
  }

  if (notice && notice.message && (!notice.source || notice.source === targetSource)) {
    containerEl.setAttribute('role', 'status');
    if (notice.kind === 'error') {
      containerEl.classList.add('is-error');
    } else if (notice.kind === 'success') {
      containerEl.classList.add('is-success');
    }

    const msgSpan = document.createElement('span');
    msgSpan.textContent = notice.message;

    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'btn-ghost-sm';
    dismissBtn.dataset.historyFeedbackAction = 'dismiss-notice';
    dismissBtn.setAttribute('aria-label', 'Dismiss message');
    dismissBtn.textContent = 'Dismiss';

    containerEl.replaceChildren(msgSpan, dismissBtn);
    containerEl.hidden = false;
    return;
  }

  containerEl.replaceChildren();
  containerEl.hidden = true;
}

/**
 * Initializes live Request History panels, filtering, pagination, loading into tabs, and deletion.
 *
 * @param {object} store - Centralized application store.
 * @param {{
 *   fetchHistoryListFn?: typeof fetchHistoryList,
 *   fetchHistoryEntryFn?: typeof fetchHistoryEntry,
 *   deleteHistoryEntryFn?: typeof deleteHistoryEntry,
 * }} [options]
 * @returns {() => void} Cleanup function
 */
export function initHistory(
  store,
  {
    fetchHistoryListFn = fetchHistoryList,
    fetchHistoryEntryFn = fetchHistoryEntry,
    deleteHistoryEntryFn = deleteHistoryEntry,
  } = {}
) {
  const workbenchListEl = document.getElementById('history-list');
  const workbenchFeedbackEl = document.getElementById('history-workbench-feedback');
  const refreshWorkbenchBtn = document.getElementById('refresh-history-btn');
  const viewAllBtn = document.getElementById('view-all-history-btn');

  const viewListEl = document.getElementById('history-view-list');
  const viewFeedbackEl = document.getElementById('history-view-feedback');
  const refreshViewBtn = document.getElementById('history-view-refresh-btn');
  const filterFormEl = document.getElementById('history-filter-form');
  const searchInputEl = document.getElementById('history-search-input');
  const methodFilterEl = document.getElementById('history-method-filter');
  const statusFilterEl = document.getElementById('history-status-filter');
  const resetFiltersBtn = document.getElementById('history-reset-filters-btn');
  const paginationSummaryEl = document.getElementById('history-pagination-summary');
  const prevPageBtn = document.getElementById('history-prev-page-btn');
  const nextPageBtn = document.getElementById('history-next-page-btn');

  /** @type {AbortController | null} */
  let activeListController = null;
  let listRequestSeq = 0;
  let searchDebounceTimer = null;

  /** @type {{ id: number, label: string, source: 'workbench' | 'view' } | null} */
  let pendingDelete = null;
  /** @type {number | null} */
  let deletingId = null;
  /** @type {number | null} */
  let loadingEntryId = null;
  /** @type {{ kind: string, message: string } | null} */
  let notice = null;
  /** @type {HTMLElement | null} */
  let returnFocusEl = null;

  const renderAll = (focusConfirmation = false) => {
    const state = store.getState();
    const items = Array.isArray(state.history) ? state.history : [];
    const pagination = state.historyPagination ?? {
      page: 1,
      limit: 10,
      total: 0,
      totalPages: 0,
    };
    const filters = state.historyFilters ?? { search: '', method: '', status: '' };
    const isLoading = Boolean(state.historyLoading);
    const error = state.historyError;
    const isBusy = deletingId !== null || loadingEntryId !== null;
    const filtersActive = hasActiveFilters(filters);

    if (searchInputEl && searchInputEl.value !== (filters.search ?? '')) {
      searchInputEl.value = filters.search ?? '';
    }
    if (methodFilterEl && methodFilterEl.value !== (filters.method ?? '')) {
      methodFilterEl.value = filters.method ?? '';
    }
    if (statusFilterEl && statusFilterEl.value !== (filters.status ?? '')) {
      statusFilterEl.value = filters.status ?? '';
    }
    if (resetFiltersBtn) {
      resetFiltersBtn.disabled = !filtersActive || isLoading;
    }
    if (refreshWorkbenchBtn) {
      refreshWorkbenchBtn.disabled = isLoading;
    }
    if (refreshViewBtn) {
      refreshViewBtn.disabled = isLoading;
    }

    renderFeedbackBanner(workbenchFeedbackEl, {
      pendingDelete,
      deletingId,
      notice,
      error: null,
      targetSource: 'workbench',
    });
    renderFeedbackBanner(viewFeedbackEl, {
      pendingDelete,
      deletingId,
      notice,
      error,
      targetSource: 'view',
    });

    if (focusConfirmation) {
      const targetContainer =
        pendingDelete?.source === 'workbench' ? workbenchFeedbackEl : viewFeedbackEl;
      const confirmBtn = targetContainer?.querySelector(
        '[data-history-feedback-action="confirm-delete"]'
      );
      if (confirmBtn instanceof HTMLElement) {
        confirmBtn.focus();
      }
    }

    // Workbench panel (#history-list)
    if (workbenchListEl) {
      workbenchListEl.setAttribute('aria-busy', String(isLoading));
      if (isLoading && items.length === 0) {
        workbenchListEl.replaceChildren(
          createStateListItem('Loading request history...')
        );
      } else if (error && items.length === 0) {
        workbenchListEl.replaceChildren(
          createStateListItem(error.message, {
            buttonLabel: 'Retry',
            buttonAction: 'retry',
          })
        );
      } else if (items.length === 0) {
        workbenchListEl.replaceChildren(
          createStateListItem(
            filtersActive
              ? 'No history entries match active filters.'
              : 'No request history yet. Click Send to record requests.',
            filtersActive
              ? { buttonLabel: 'Reset Filters', buttonAction: 'reset-filters' }
              : undefined
          )
        );
      } else {
        const frag = document.createDocumentFragment();
        for (const entry of items) {
          frag.append(
            createWorkbenchHistoryItem(
              entry,
              entry.id === state.selectedHistoryId,
              isBusy
            )
          );
        }
        workbenchListEl.replaceChildren(frag);
      }
    }

    // Full History view (#history-view-list)
    if (viewListEl) {
      viewListEl.setAttribute('aria-busy', String(isLoading));
      if (isLoading && items.length === 0) {
        viewListEl.replaceChildren(createStateListItem('Loading request history...'));
      } else if (error && items.length === 0) {
        viewListEl.replaceChildren(
          createStateListItem(error.message, {
            buttonLabel: 'Retry',
            buttonAction: 'retry',
          })
        );
      } else if (items.length === 0) {
        viewListEl.replaceChildren(
          createStateListItem(
            filtersActive
              ? 'No history entries match your search or filters.'
              : 'No request history recorded yet. Execute an API request to inspect it here.',
            filtersActive
              ? { buttonLabel: 'Clear Filters', buttonAction: 'reset-filters' }
              : undefined
          )
        );
      } else {
        const frag = document.createDocumentFragment();
        for (const entry of items) {
          frag.append(
            createFullHistoryCard(
              entry,
              entry.id === state.selectedHistoryId,
              isBusy
            )
          );
        }
        viewListEl.replaceChildren(frag);
      }
    }

    // Pagination footer
    const totalPages = Math.max(1, Number(pagination.totalPages || 0));
    const currentPage = Math.min(Math.max(1, Number(pagination.page || 1)), totalPages);
    const totalItems = Number(pagination.total || 0);

    if (paginationSummaryEl) {
      paginationSummaryEl.textContent =
        totalItems === 0
          ? '0 entries'
          : `Page ${currentPage} of ${totalPages} (${totalItems} total)`;
    }
    if (prevPageBtn) {
      prevPageBtn.disabled = isLoading || currentPage <= 1 || totalItems === 0;
    }
    if (nextPageBtn) {
      nextPageBtn.disabled =
        isLoading || currentPage >= Number(pagination.totalPages || 0);
    }
  };

  const loadHistory = async () => {
    if (activeListController) {
      activeListController.abort();
      activeListController = null;
    }

    const controller =
      typeof AbortController === 'function' ? new AbortController() : null;
    activeListController = controller;
    const seq = ++listRequestSeq;

    const { historyFilters, historyPagination } = store.getState();
    store.setHistoryLoading(true);

    const result = await fetchHistoryListFn(
      {
        page: historyPagination.page,
        limit: historyPagination.limit,
        method: historyFilters.method,
        status: historyFilters.status,
        search: historyFilters.search,
      },
      { signal: controller?.signal }
    );

    if (seq !== listRequestSeq || result?.aborted) {
      return;
    }

    if (activeListController === controller) {
      activeListController = null;
    }

    if (result.ok) {
      const items = Array.isArray(result.data?.items) ? result.data.items : [];
      const pag = result.data?.pagination ?? {};
      if (
        items.length === 0 &&
        Number(pag.total) > 0 &&
        Number(pag.page) > 1
      ) {
        const targetPage = Math.max(1, Number(pag.totalPages || 1));
        store.setHistoryData(result.data);
        store.setHistoryPage(targetPage);
        return;
      }
      store.setHistoryData(result.data);
    } else {
      store.setHistoryError({
        code: result.code,
        message: result.error,
      });
    }
  };

  const handleLoadEntry = async (rawId) => {
    const historyId = Number(rawId);
    if (!Number.isInteger(historyId) || historyId <= 0 || loadingEntryId !== null) {
      return;
    }

    loadingEntryId = historyId;
    notice = null;
    renderAll();

    try {
      const result = await fetchHistoryEntryFn(historyId);
      if (result.ok) {
        store.openTabFromHistory(result.data);
      } else {
        notice = {
          kind: 'error',
          source: store.getState().activeView === 'history' ? 'view' : 'workbench',
          message: result.error || 'Unable to load the selected history entry.',
        };
      }
    } finally {
      loadingEntryId = null;
      renderAll();
    }
  };

  const requestDeleteConfirmation = (rawId, source, triggerEl) => {
    const historyId = Number(rawId);
    if (!Number.isInteger(historyId) || historyId <= 0 || deletingId !== null) {
      return;
    }
    const entry = store.getState().history.find((item) => item.id === historyId);
    const label = entry
      ? `${entry.method} ${getUrlDisplayPath(entry.url)}`
      : `Entry #${historyId}`;
    returnFocusEl = triggerEl instanceof HTMLElement ? triggerEl : null;
    notice = null;
    pendingDelete = { id: historyId, label, source };
    renderAll(true);
  };

  const cancelDeleteConfirmation = () => {
    if (!pendingDelete) {
      return;
    }
    pendingDelete = null;
    renderAll();
    if (returnFocusEl && returnFocusEl.isConnected) {
      returnFocusEl.focus();
    }
    returnFocusEl = null;
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deletingId !== null) {
      return;
    }
    const targetId = pendingDelete.id;
    const targetSource = pendingDelete.source;
    deletingId = targetId;
    renderAll();

    try {
      const result = await deleteHistoryEntryFn(targetId);
      if (result.ok) {
        pendingDelete = null;
        returnFocusEl = null;
        if (store.getState().selectedHistoryId === targetId) {
          store.setSelectedHistoryId(null);
        }
        notice = {
          kind: 'success',
          source: targetSource,
          message: 'History entry deleted.',
        };
        deletingId = null;
        await loadHistory();
      } else {
        deletingId = null;
        pendingDelete = null;
        notice = {
          kind: 'error',
          source: targetSource,
          message: result.error || 'Failed to delete history entry.',
        };
        renderAll();
      }
    } catch {
      deletingId = null;
      pendingDelete = null;
      notice = {
        kind: 'error',
        source: targetSource,
        message: 'Unexpected error while deleting history entry.',
      };
      renderAll();
    }
  };

  const handleListClick = (source) => (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const stateActionBtn = target.closest('[data-history-state-action]');
    if (stateActionBtn instanceof HTMLElement) {
      const stateAction = stateActionBtn.dataset.historyStateAction;
      if (stateAction === 'retry') {
        loadHistory();
      } else if (stateAction === 'reset-filters') {
        store.resetHistoryFilters();
      }
      return;
    }

    const actionBtn = target.closest('[data-history-action][data-history-id]');
    if (!(actionBtn instanceof HTMLElement)) {
      return;
    }

    const action = actionBtn.dataset.historyAction;
    const historyId = actionBtn.dataset.historyId;
    if (action === 'load') {
      handleLoadEntry(historyId);
    } else if (action === 'delete') {
      requestDeleteConfirmation(historyId, source, actionBtn);
    }
  };

  const handleFeedbackClick = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const actionBtn = target.closest('[data-history-feedback-action]');
    if (!(actionBtn instanceof HTMLElement)) {
      return;
    }

    const action = actionBtn.dataset.historyFeedbackAction;
    if (action === 'confirm-delete') {
      confirmDelete();
    } else if (action === 'cancel-delete') {
      cancelDeleteConfirmation();
    } else if (action === 'retry') {
      notice = null;
      loadHistory();
    } else if (action === 'dismiss-notice') {
      notice = null;
      renderAll();
    }
  };

  const handleDocumentKeyDown = (event) => {
    if (event.key === 'Escape' && pendingDelete && deletingId === null) {
      cancelDeleteConfirmation();
    }
  };

  const handleRefreshClick = () => {
    notice = null;
    loadHistory();
  };

  const handleViewAllClick = () => {
    store.setActiveView('history');
  };

  const handleFilterSubmit = (event) => {
    event.preventDefault();
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    store.setHistoryFilters({
      search: searchInputEl ? searchInputEl.value : '',
      method: methodFilterEl ? methodFilterEl.value : '',
      status: statusFilterEl ? statusFilterEl.value : '',
    });
  };

  const handleSearchInput = () => {
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
    }
    const nextSearch = searchInputEl ? searchInputEl.value : '';
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null;
      store.setHistoryFilters({ search: nextSearch });
    }, SEARCH_DEBOUNCE_MS);
  };

  const handleMethodChange = () => {
    if (methodFilterEl) {
      store.setHistoryFilters({ method: methodFilterEl.value });
    }
  };

  const handleStatusChange = () => {
    if (statusFilterEl) {
      store.setHistoryFilters({ status: statusFilterEl.value });
    }
  };

  const handleResetFilters = () => {
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    notice = null;
    store.resetHistoryFilters();
  };

  const handlePrevPage = () => {
    const currentPage = store.getState().historyPagination?.page ?? 1;
    if (currentPage > 1) {
      store.setHistoryPage(currentPage - 1);
    }
  };

  const handleNextPage = () => {
    const pagination = store.getState().historyPagination ?? {};
    const currentPage = Number(pagination.page ?? 1);
    const totalPages = Number(pagination.totalPages ?? 0);
    if (currentPage < totalPages) {
      store.setHistoryPage(currentPage + 1);
    }
  };

  const onWorkbenchListClick = handleListClick('workbench');
  const onViewListClick = handleListClick('view');

  if (workbenchListEl) {
    workbenchListEl.addEventListener('click', onWorkbenchListClick);
  }
  if (viewListEl) {
    viewListEl.addEventListener('click', onViewListClick);
  }
  if (workbenchFeedbackEl) {
    workbenchFeedbackEl.addEventListener('click', handleFeedbackClick);
  }
  if (viewFeedbackEl) {
    viewFeedbackEl.addEventListener('click', handleFeedbackClick);
  }
  if (refreshWorkbenchBtn) {
    refreshWorkbenchBtn.addEventListener('click', handleRefreshClick);
  }
  if (viewAllBtn) {
    viewAllBtn.addEventListener('click', handleViewAllClick);
  }
  if (refreshViewBtn) {
    refreshViewBtn.addEventListener('click', handleRefreshClick);
  }
  if (filterFormEl) {
    filterFormEl.addEventListener('submit', handleFilterSubmit);
  }
  if (searchInputEl) {
    searchInputEl.addEventListener('input', handleSearchInput);
  }
  if (methodFilterEl) {
    methodFilterEl.addEventListener('change', handleMethodChange);
  }
  if (statusFilterEl) {
    statusFilterEl.addEventListener('change', handleStatusChange);
  }
  if (resetFiltersBtn) {
    resetFiltersBtn.addEventListener('click', handleResetFilters);
  }
  if (prevPageBtn) {
    prevPageBtn.addEventListener('click', handlePrevPage);
  }
  if (nextPageBtn) {
    nextPageBtn.addEventListener('click', handleNextPage);
  }
  document.addEventListener('keydown', handleDocumentKeyDown);

  const unsubscribe = store.subscribe((nextState, prevState) => {
    const queryChanged =
      nextState.historyFilters !== prevState.historyFilters ||
      nextState.historyPagination?.page !== prevState.historyPagination?.page ||
      nextState.historyRefreshVersion !== prevState.historyRefreshVersion;

    if (queryChanged) {
      loadHistory();
    }

    const uiChanged =
      queryChanged ||
      nextState.history !== prevState.history ||
      nextState.historyLoading !== prevState.historyLoading ||
      nextState.historyError !== prevState.historyError ||
      nextState.selectedHistoryId !== prevState.selectedHistoryId ||
      nextState.historyPagination !== prevState.historyPagination;

    if (uiChanged) {
      renderAll();
    }
  });

  renderAll();
  loadHistory();

  return () => {
    unsubscribe();
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    if (activeListController) {
      activeListController.abort();
      activeListController = null;
    }
    if (workbenchListEl) {
      workbenchListEl.removeEventListener('click', onWorkbenchListClick);
    }
    if (viewListEl) {
      viewListEl.removeEventListener('click', onViewListClick);
    }
    if (workbenchFeedbackEl) {
      workbenchFeedbackEl.removeEventListener('click', handleFeedbackClick);
    }
    if (viewFeedbackEl) {
      viewFeedbackEl.removeEventListener('click', handleFeedbackClick);
    }
    if (refreshWorkbenchBtn) {
      refreshWorkbenchBtn.removeEventListener('click', handleRefreshClick);
    }
    if (viewAllBtn) {
      viewAllBtn.removeEventListener('click', handleViewAllClick);
    }
    if (refreshViewBtn) {
      refreshViewBtn.removeEventListener('click', handleRefreshClick);
    }
    if (filterFormEl) {
      filterFormEl.removeEventListener('submit', handleFilterSubmit);
    }
    if (searchInputEl) {
      searchInputEl.removeEventListener('input', handleSearchInput);
    }
    if (methodFilterEl) {
      methodFilterEl.removeEventListener('change', handleMethodChange);
    }
    if (statusFilterEl) {
      statusFilterEl.removeEventListener('change', handleStatusChange);
    }
    if (resetFiltersBtn) {
      resetFiltersBtn.removeEventListener('click', handleResetFilters);
    }
    if (prevPageBtn) {
      prevPageBtn.removeEventListener('click', handlePrevPage);
    }
    if (nextPageBtn) {
      nextPageBtn.removeEventListener('click', handleNextPage);
    }
    document.removeEventListener('keydown', handleDocumentKeyDown);
  };
}
