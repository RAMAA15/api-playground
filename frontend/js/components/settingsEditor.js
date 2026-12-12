/**
 * settingsEditor.js
 * Manages per-tab Request Settings:
 * - Request Timeout (1-120s numeric input with validation)
 * - Follow Redirects (toggle switch, default enabled)
 * - SSL Certificate Verification (toggle switch, default enabled + security warning when disabled)
 * - Automatically Format JSON (toggle switch, default enabled)
 * - Clear Settings (reset to defaults)
 */

import { DEFAULT_REQUEST_SETTINGS } from '../data/sampleData.js';
import { validateRequestTimeout } from '../state/store.js';

/**
 * Updates the timeout input's validation state and error message.
 *
 * @param {HTMLInputElement | null} timeoutInputEl
 * @param {HTMLElement | null} errorEl
 * @param {string} [errorMessage='']
 */
function renderTimeoutError(timeoutInputEl, errorEl, errorMessage = '') {
  const hasError = Boolean(errorMessage);

  if (timeoutInputEl) {
    if (hasError) {
      timeoutInputEl.setAttribute('aria-invalid', 'true');
      timeoutInputEl.setAttribute(
        'aria-describedby',
        'setting-timeout-desc settings-timeout-error'
      );
    } else {
      timeoutInputEl.removeAttribute('aria-invalid');
      timeoutInputEl.setAttribute('aria-describedby', 'setting-timeout-desc');
    }
  }

  if (errorEl) {
    errorEl.textContent = errorMessage;
    errorEl.hidden = !hasError;
  }
}

/**
 * Updates a toggle switch checkbox's checked and aria-checked attributes.
 *
 * @param {HTMLInputElement | null} checkboxEl
 * @param {boolean} isEnabled
 */
function renderToggle(checkboxEl, isEnabled) {
  if (!checkboxEl) {
    return;
  }
  const normalized = Boolean(isEnabled);
  checkboxEl.checked = normalized;
  checkboxEl.setAttribute('aria-checked', String(normalized));
}

/**
 * Mounts the Settings editor on `#config-panel-settings`.
 *
 * @param {object} options
 * @param {(patch: object) => boolean} options.onChange
 * @param {() => boolean} options.onReset
 * @returns {{ render: (settings: object, tabId?: string, action?: string) => void, destroy: () => void }}
 */
export function createSettingsEditor({ onChange, onReset }) {
  const timeoutInputEl = document.getElementById('setting-timeout');
  const timeoutErrorEl = document.getElementById('settings-timeout-error');
  const redirectsToggleEl = document.getElementById('setting-follow-redirects');
  const sslToggleEl = document.getElementById('setting-ssl-verification');
  const sslWarningEl = document.getElementById('settings-ssl-warning');
  const autoFormatToggleEl = document.getElementById('setting-auto-format-json');
  const resetBtnEl = document.getElementById('reset-settings-btn');
  const statusFeedbackEl = document.getElementById('settings-status-feedback');

  let lastRenderedTabId = null;

  const setStatusFeedback = (message = '') => {
    if (statusFeedbackEl) {
      statusFeedbackEl.textContent = message;
    }
  };

  const render = (
    settings = DEFAULT_REQUEST_SETTINGS,
    tabId = null,
    action = ''
  ) => {
    const safeSettings = {
      ...DEFAULT_REQUEST_SETTINGS,
      ...(settings && typeof settings === 'object' ? settings : {}),
    };

    const switchedTab = tabId !== lastRenderedTabId;
    const wasReset = action === 'tabs:resetSettings';
    lastRenderedTabId = tabId;

    if (switchedTab || wasReset) {
      renderTimeoutError(timeoutInputEl, timeoutErrorEl, '');
      if (switchedTab) {
        setStatusFeedback('');
      }
    }

    if (timeoutInputEl) {
      const nextTimeoutStr = String(safeSettings.timeoutSeconds);
      if (switchedTab || wasReset || !timeoutInputEl.getAttribute('aria-invalid')) {
        if (timeoutInputEl.value !== nextTimeoutStr) {
          timeoutInputEl.value = nextTimeoutStr;
        }
      }
    }

    renderToggle(redirectsToggleEl, safeSettings.followRedirects);
    renderToggle(sslToggleEl, safeSettings.sslVerification);
    renderToggle(autoFormatToggleEl, safeSettings.autoFormatJson);

    if (sslWarningEl) {
      sslWarningEl.hidden = Boolean(safeSettings.sslVerification);
    }
  };

  const handleTimeoutInput = (event) => {
    const input = event.currentTarget;
    if (!(input instanceof HTMLInputElement)) {
      return;
    }

    setStatusFeedback('');
    const result = validateRequestTimeout(input.value);
    if (!result.valid) {
      renderTimeoutError(timeoutInputEl, timeoutErrorEl, result.error);
      return;
    }

    renderTimeoutError(timeoutInputEl, timeoutErrorEl, '');
    if (typeof onChange === 'function') {
      onChange({ timeoutSeconds: result.value });
    }
  };

  const handleToggleChange = (settingKey) => (event) => {
    const input = event.currentTarget;
    if (!(input instanceof HTMLInputElement)) {
      return;
    }

    setStatusFeedback('');
    const isEnabled = Boolean(input.checked);
    input.setAttribute('aria-checked', String(isEnabled));

    if (settingKey === 'sslVerification' && sslWarningEl) {
      sslWarningEl.hidden = isEnabled;
    }

    if (typeof onChange === 'function') {
      onChange({ [settingKey]: isEnabled });
    }
  };

  const handleResetClick = () => {
    if (typeof onReset === 'function') {
      onReset();
    }
    renderTimeoutError(timeoutInputEl, timeoutErrorEl, '');
    setStatusFeedback('Settings reset to defaults.');
  };

  const handleRedirectsChange = handleToggleChange('followRedirects');
  const handleSslChange = handleToggleChange('sslVerification');
  const handleAutoFormatChange = handleToggleChange('autoFormatJson');

  if (timeoutInputEl) {
    timeoutInputEl.addEventListener('input', handleTimeoutInput);
  }
  if (redirectsToggleEl) {
    redirectsToggleEl.addEventListener('change', handleRedirectsChange);
  }
  if (sslToggleEl) {
    sslToggleEl.addEventListener('change', handleSslChange);
  }
  if (autoFormatToggleEl) {
    autoFormatToggleEl.addEventListener('change', handleAutoFormatChange);
  }
  if (resetBtnEl) {
    resetBtnEl.addEventListener('click', handleResetClick);
  }

  return {
    render,
    destroy() {
      if (timeoutInputEl) {
        timeoutInputEl.removeEventListener('input', handleTimeoutInput);
      }
      if (redirectsToggleEl) {
        redirectsToggleEl.removeEventListener('change', handleRedirectsChange);
      }
      if (sslToggleEl) {
        sslToggleEl.removeEventListener('change', handleSslChange);
      }
      if (autoFormatToggleEl) {
        autoFormatToggleEl.removeEventListener('change', handleAutoFormatChange);
      }
      if (resetBtnEl) {
        resetBtnEl.removeEventListener('click', handleResetClick);
      }
    },
  };
}
