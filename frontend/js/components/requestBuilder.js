/**
 * requestBuilder.js
 * Manages the Request Builder Bar:
 * - HTTP Method dropdown (open/close, keyboard navigation, colors, per-tab state)
 * - URL input handling, validation, and per-tab restoration
 * - Automatic URL-to-Params synchronization via store.js
 * - Live request execution via POST /api/execute with loading state and duplicate-click protection
 */

import { SUPPORTED_METHODS } from '../data/sampleData.js';
import { executeApiRequest } from '../services/apiClient.js';
import { validateJsonText } from '../utils/formatters.js';
import { validateRequestUrl } from '../utils/url.js';

const METHOD_CLASSES = SUPPORTED_METHODS.map(
  (method) => `method-${method.toLowerCase()}`
);

/**
 * Updates the method trigger label, semantic color class, and option aria-selected states.
 *
 * @param {string} method
 * @param {HTMLElement | null} methodTextEl
 * @param {HTMLButtonElement | null} triggerEl
 * @param {HTMLElement[]} optionEls
 */
function renderMethodSelection(method, methodTextEl, triggerEl, optionEls) {
  const safeMethod = SUPPORTED_METHODS.includes(method) ? method : 'GET';

  if (methodTextEl) {
    methodTextEl.textContent = safeMethod;
  }

  if (triggerEl) {
    triggerEl.classList.remove(...METHOD_CLASSES);
    triggerEl.classList.add(`method-${safeMethod.toLowerCase()}`);
  }

  for (const optionEl of optionEls) {
    const isSelected = optionEl.dataset.method === safeMethod;
    optionEl.setAttribute('aria-selected', String(isSelected));
  }
}

/**
 * Ensures an accessible live-region feedback element exists right below the request form.
 *
 * @param {HTMLFormElement | null} formEl
 * @returns {HTMLParagraphElement | null}
 */
function ensureFeedbackElement(formEl) {
  const existing = document.getElementById('request-feedback');
  if (existing instanceof HTMLParagraphElement) {
    return existing;
  }
  if (!formEl) {
    return null;
  }

  const feedbackEl = document.createElement('p');
  feedbackEl.id = 'request-feedback';
  feedbackEl.className = 'status-badge';
  feedbackEl.setAttribute('role', 'status');
  feedbackEl.setAttribute('aria-live', 'polite');
  feedbackEl.hidden = true;
  formEl.insertAdjacentElement('afterend', feedbackEl);
  return feedbackEl;
}

/**
 * Displays a validation error or informational message in the request feedback banner.
 *
 * @param {HTMLParagraphElement | null} feedbackEl
 * @param {HTMLInputElement | null} urlInputEl
 * @param {'error' | 'info' | 'none'} kind
 * @param {string} [message='']
 */
function renderRequestFeedback(feedbackEl, urlInputEl, kind, message = '') {
  if (urlInputEl) {
    if (kind === 'error') {
      urlInputEl.setAttribute('aria-invalid', 'true');
      if (feedbackEl) {
        urlInputEl.setAttribute('aria-describedby', feedbackEl.id);
      }
    } else {
      urlInputEl.removeAttribute('aria-invalid');
      urlInputEl.removeAttribute('aria-describedby');
    }
  }

  if (!feedbackEl) {
    return;
  }

  feedbackEl.classList.remove('status-error', 'status-info', 'status-success');

  if (kind === 'none' || !message) {
    feedbackEl.textContent = '';
    feedbackEl.hidden = true;
    return;
  }

  feedbackEl.classList.add(kind === 'error' ? 'status-error' : 'status-info');
  feedbackEl.textContent = message;
  feedbackEl.hidden = false;
}

/**
 * Synchronizes the URL input value with the active tab's stored URL.
 *
 * @param {string} url
 * @param {HTMLInputElement | null} urlInputEl
 */
function renderUrlValue(url, urlInputEl) {
  if (!urlInputEl) {
    return;
  }
  const nextUrl = url ?? '';
  if (urlInputEl.value !== nextUrl) {
    urlInputEl.value = nextUrl;
  }
}

/**
 * Updates the Send button label, disabled state, and aria-busy attribute.
 *
 * @param {HTMLButtonElement | null} sendBtnEl
 * @param {boolean} isLoading
 */
function renderSendButtonState(sendBtnEl, isLoading) {
  if (!sendBtnEl) {
    return;
  }
  const loading = Boolean(isLoading);
  sendBtnEl.disabled = loading;
  sendBtnEl.setAttribute('aria-busy', String(loading));
  const labelEl = sendBtnEl.querySelector('span');
  if (labelEl) {
    labelEl.textContent = loading ? 'Sending...' : 'Send';
  }
}

/**
 * Initializes the Request Builder Bar and synchronizes it with the active request tab.
 *
 * @param {object} store - Centralized application store.
 * @param {{ executeRequestFn?: typeof executeApiRequest }} [options]
 * @returns {() => void} Cleanup function to detach listeners and subscription.
 */
export function initRequestBuilder(
  store,
  { executeRequestFn = executeApiRequest } = {}
) {
  const formEl = document.getElementById('request-form');
  const dropdownEl = document.getElementById('method-dropdown');
  const triggerEl = document.getElementById('method-dropdown-trigger');
  const methodTextEl = document.getElementById('selected-method-text');
  const menuEl = document.getElementById('method-dropdown-menu');
  const urlInputEl = document.getElementById('request-url');
  const sendBtnEl = document.getElementById('send-request-btn');
  const optionEls = menuEl
    ? Array.from(menuEl.querySelectorAll('[role="option"][data-method]'))
    : [];
  const feedbackEl = ensureFeedbackElement(formEl);

  let isOpen = false;
  let hasValidationError = false;
  /** @type {Map<string, AbortController>} */
  const inFlightControllers = new Map();

  const focusOptionAtIndex = (index) => {
    if (optionEls.length === 0) {
      return;
    }
    const normalizedIndex =
      ((index % optionEls.length) + optionEls.length) % optionEls.length;
    optionEls[normalizedIndex].focus();
  };

  const openMenu = ({ focusIndex = null } = {}) => {
    if (!menuEl || !triggerEl || isOpen) {
      return;
    }
    isOpen = true;
    menuEl.hidden = false;
    triggerEl.setAttribute('aria-expanded', 'true');

    if (focusIndex !== null) {
      focusOptionAtIndex(focusIndex);
      return;
    }

    const activeMethod = store.getActiveTab()?.method ?? 'GET';
    const selectedIndex = optionEls.findIndex(
      (option) => option.dataset.method === activeMethod
    );
    focusOptionAtIndex(selectedIndex >= 0 ? selectedIndex : 0);
  };

  const closeMenu = ({ restoreFocus = false } = {}) => {
    if (!menuEl || !triggerEl || !isOpen) {
      return;
    }
    isOpen = false;
    menuEl.hidden = true;
    triggerEl.setAttribute('aria-expanded', 'false');

    if (restoreFocus) {
      triggerEl.focus();
    }
  };

  const selectMethod = (method) => {
    if (!method) {
      return;
    }
    store.setActiveMethod(method);
    closeMenu({ restoreFocus: true });
  };

  const clearFeedback = () => {
    hasValidationError = false;
    renderRequestFeedback(feedbackEl, urlInputEl, 'none');
  };

  const handleFormSubmit = async (event) => {
    event.preventDefault();

    const activeTab = store.getActiveTab();
    if (!activeTab) {
      return;
    }

    const requestTabId = activeTab.id;
    if (activeTab.isLoading || inFlightControllers.has(requestTabId)) {
      return;
    }

    const rawUrl = urlInputEl ? urlInputEl.value : activeTab.url ?? '';
    const validation = validateRequestUrl(rawUrl);

    if (!validation.valid) {
      hasValidationError = true;
      renderRequestFeedback(feedbackEl, urlInputEl, 'error', validation.error);
      if (urlInputEl) {
        urlInputEl.focus();
      }
      return;
    }

    if (activeTab.body?.type === 'json' && activeTab.body.content?.trim()) {
      const jsonCheck = validateJsonText(activeTab.body.content);
      if (!jsonCheck.valid) {
        hasValidationError = true;
        renderRequestFeedback(
          feedbackEl,
          urlInputEl,
          'error',
          `Fix invalid JSON in the Body tab before sending: ${jsonCheck.error}`
        );
        return;
      }
    }

    clearFeedback();

    const tabSnapshot = {
      ...activeTab,
      url: rawUrl,
    };
    const controller =
      typeof AbortController === 'function' ? new AbortController() : null;
    if (controller) {
      inFlightControllers.set(requestTabId, controller);
    }

    store.setTabLoading(requestTabId, true);

    try {
      const result = await executeRequestFn(tabSnapshot, {
        signal: controller?.signal,
      });

      if (result?.aborted) {
        return;
      }

      const tabStillExists = store
        .getState()
        .tabs.some((tab) => tab.id === requestTabId);
      if (!tabStillExists) {
        return;
      }

      if (result.ok) {
        store.setTabResponse(requestTabId, result.data);
        if (typeof store.requestHistoryRefresh === 'function') {
          store.requestHistoryRefresh({ resetPage: true });
        }
      } else {
        store.setTabError(requestTabId, {
          status: result.httpStatus,
          code: result.code,
          message: result.error,
        });
        if (
          result.httpStatus > 0 &&
          result.code !== 'VALIDATION_ERROR' &&
          typeof store.requestHistoryRefresh === 'function'
        ) {
          store.requestHistoryRefresh({ resetPage: true });
        }
      }
    } catch {
      const tabStillExists = store
        .getState()
        .tabs.some((tab) => tab.id === requestTabId);
      if (tabStillExists) {
        store.setTabError(requestTabId, {
          status: 0,
          code: 'EXECUTION_ERROR',
          message: 'Unexpected error while executing request.',
        });
      }
    } finally {
      inFlightControllers.delete(requestTabId);
      const currentTab = store
        .getState()
        .tabs.find((tab) => tab.id === requestTabId);
      if (currentTab?.isLoading) {
        store.setTabLoading(requestTabId, false);
      }
    }
  };

  const handleUrlInput = (event) => {
    const input = event.currentTarget;
    if (!(input instanceof HTMLInputElement)) {
      return;
    }

    store.setActiveUrl(input.value);

    if (hasValidationError) {
      const validation = validateRequestUrl(input.value);
      if (validation.valid) {
        clearFeedback();
      } else {
        renderRequestFeedback(feedbackEl, urlInputEl, 'error', validation.error);
      }
    } else if (feedbackEl && !feedbackEl.hidden) {
      clearFeedback();
    }
  };

  const handleTriggerClick = () => {
    if (isOpen) {
      closeMenu({ restoreFocus: false });
    } else {
      openMenu();
    }
  };

  const handleTriggerKeyDown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!isOpen) {
        openMenu({ focusIndex: 0 });
      } else {
        focusOptionAtIndex(0);
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) {
        openMenu({ focusIndex: optionEls.length - 1 });
      } else {
        focusOptionAtIndex(optionEls.length - 1);
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (isOpen) {
        closeMenu({ restoreFocus: true });
      } else {
        openMenu();
      }
    } else if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      closeMenu({ restoreFocus: true });
    }
  };

  const handleMenuClick = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const optionEl = target.closest('[role="option"][data-method]');
    if (optionEl instanceof HTMLElement && optionEl.dataset.method) {
      selectMethod(optionEl.dataset.method);
    }
  };

  const handleMenuKeyDown = (event) => {
    if (!isOpen || optionEls.length === 0) {
      return;
    }

    const currentOption =
      document.activeElement instanceof Element
        ? document.activeElement.closest('[role="option"][data-method]')
        : null;
    const currentIndex = currentOption ? optionEls.indexOf(currentOption) : 0;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusOptionAtIndex(currentIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusOptionAtIndex(currentIndex - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusOptionAtIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusOptionAtIndex(optionEls.length - 1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (currentOption instanceof HTMLElement && currentOption.dataset.method) {
        selectMethod(currentOption.dataset.method);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu({ restoreFocus: true });
    } else if (event.key === 'Tab') {
      closeMenu({ restoreFocus: false });
    } else if (event.key.length === 1 && /^[a-z]$/i.test(event.key)) {
      const char = event.key.toUpperCase();
      for (let offset = 1; offset <= optionEls.length; offset += 1) {
        const candidateIndex = (currentIndex + offset) % optionEls.length;
        const candidateMethod = optionEls[candidateIndex].dataset.method ?? '';
        if (candidateMethod.startsWith(char)) {
          event.preventDefault();
          focusOptionAtIndex(candidateIndex);
          break;
        }
      }
    }
  };

  const handleDocumentClick = (event) => {
    if (!isOpen || !dropdownEl) {
      return;
    }
    const target = event.target;
    if (target instanceof Node && !dropdownEl.contains(target)) {
      closeMenu({ restoreFocus: false });
    }
  };

  if (formEl) {
    formEl.addEventListener('submit', handleFormSubmit);
  }
  if (urlInputEl) {
    urlInputEl.addEventListener('input', handleUrlInput);
  }
  if (triggerEl) {
    triggerEl.addEventListener('click', handleTriggerClick);
    triggerEl.addEventListener('keydown', handleTriggerKeyDown);
  }
  if (menuEl) {
    menuEl.addEventListener('click', handleMenuClick);
    menuEl.addEventListener('keydown', handleMenuKeyDown);
  }
  document.addEventListener('click', handleDocumentClick);

  const initialTab = store.getActiveTab();
  renderMethodSelection(
    initialTab?.method ?? 'GET',
    methodTextEl,
    triggerEl,
    optionEls
  );
  renderUrlValue(initialTab?.url ?? '', urlInputEl);
  renderSendButtonState(sendBtnEl, initialTab?.isLoading ?? false);

  const unsubscribe = store.subscribe((nextState, prevState) => {
    // Abort any in-flight request belonging to a closed tab.
    if (nextState.tabs.length < prevState.tabs.length) {
      const liveIds = new Set(nextState.tabs.map((tab) => tab.id));
      for (const [tabId, controller] of inFlightControllers.entries()) {
        if (!liveIds.has(tabId)) {
          controller.abort();
          inFlightControllers.delete(tabId);
        }
      }
    }

    const nextTab = nextState.tabs.find((tab) => tab.id === nextState.activeTabId);
    const prevTab = prevState.tabs.find((tab) => tab.id === prevState.activeTabId);

    if (nextState.activeTabId !== prevState.activeTabId) {
      closeMenu({ restoreFocus: false });
      clearFeedback();
      renderMethodSelection(
        nextTab?.method ?? 'GET',
        methodTextEl,
        triggerEl,
        optionEls
      );
      renderUrlValue(nextTab?.url ?? '', urlInputEl);
      renderSendButtonState(sendBtnEl, nextTab?.isLoading ?? false);
      return;
    }

    if (nextTab?.method !== prevTab?.method) {
      renderMethodSelection(
        nextTab?.method ?? 'GET',
        methodTextEl,
        triggerEl,
        optionEls
      );
    }

    if (nextTab?.url !== prevTab?.url) {
      renderUrlValue(nextTab?.url ?? '', urlInputEl);
    }

    if (nextTab?.isLoading !== prevTab?.isLoading) {
      renderSendButtonState(sendBtnEl, nextTab?.isLoading ?? false);
    }
  });

  return () => {
    unsubscribe();
    for (const controller of inFlightControllers.values()) {
      controller.abort();
    }
    inFlightControllers.clear();
    if (formEl) {
      formEl.removeEventListener('submit', handleFormSubmit);
    }
    if (urlInputEl) {
      urlInputEl.removeEventListener('input', handleUrlInput);
    }
    if (triggerEl) {
      triggerEl.removeEventListener('click', handleTriggerClick);
      triggerEl.removeEventListener('keydown', handleTriggerKeyDown);
    }
    if (menuEl) {
      menuEl.removeEventListener('click', handleMenuClick);
      menuEl.removeEventListener('keydown', handleMenuKeyDown);
    }
    document.removeEventListener('click', handleDocumentClick);
  };
}
