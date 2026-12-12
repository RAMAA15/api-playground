/**
 * bodyEditor.js
 * Manages the Request Body editor (None, JSON, Raw Text) with JSON validation,
 * non-destructive JSON formatting, empty-state display, and per-tab store sync.
 */

import { formatJsonText, validateJsonText } from '../utils/formatters.js';

const JSON_PLACEHOLDER = '{\n  "title": "Sample Request",\n  "body": "Example payload"\n}';
const RAW_PLACEHOLDER = 'Enter plain text request body...';

/**
 * Updates the validation feedback banner and textarea aria-invalid state.
 *
 * @param {HTMLTextAreaElement | null} textareaEl
 * @param {HTMLElement | null} feedbackEl
 * @param {'none' | 'error' | 'success' | 'info'} kind
 * @param {string} [message='']
 */
function renderFeedback(textareaEl, feedbackEl, kind, message = '') {
  if (textareaEl) {
    if (kind === 'error') {
      textareaEl.setAttribute('aria-invalid', 'true');
      if (feedbackEl) {
        textareaEl.setAttribute('aria-describedby', feedbackEl.id);
      }
    } else {
      textareaEl.removeAttribute('aria-invalid');
      textareaEl.removeAttribute('aria-describedby');
    }
  }

  if (!feedbackEl) {
    return;
  }

  feedbackEl.classList.remove('status-error', 'status-success', 'status-info');

  if (kind === 'none' || !message) {
    feedbackEl.textContent = '';
    feedbackEl.hidden = true;
    return;
  }

  const statusClass =
    kind === 'error'
      ? 'status-error'
      : kind === 'success'
        ? 'status-success'
        : 'status-info';
  feedbackEl.classList.add(statusClass);
  feedbackEl.textContent = message;
  feedbackEl.hidden = false;
}

/**
 * Mounts the Request Body editor on `#config-panel-body`.
 *
 * @param {object} options
 * @param {(type: string) => void} options.onTypeChange
 * @param {(content: string) => void} options.onContentChange
 * @returns {{ render: (body: { type: string, content: string }) => void, destroy: () => void }}
 */
export function createBodyEditor({ onTypeChange, onContentChange }) {
  const panelEl = document.getElementById('config-panel-body');
  const radioEls = panelEl
    ? Array.from(panelEl.querySelectorAll('input[type="radio"][name="body-type"]'))
    : [];
  const formatBtnEl = document.getElementById('format-json-btn');
  const emptyStateEl = document.getElementById('body-empty-state');
  const textareaEl = document.getElementById('request-body-editor');
  const feedbackEl = document.getElementById('body-validation-feedback');

  let currentBodyType = 'none';

  const syncValidationForJson = (content, { showFormatHint = false } = {}) => {
    const validation = validateJsonText(content);
    if (!validation.valid) {
      renderFeedback(
        textareaEl,
        feedbackEl,
        'error',
        `Invalid JSON: ${validation.error}`
      );
      return false;
    }

    if (showFormatHint && validation.isEmpty) {
      renderFeedback(
        textareaEl,
        feedbackEl,
        'info',
        'Enter a JSON payload before formatting.'
      );
      return true;
    }

    renderFeedback(textareaEl, feedbackEl, 'none');
    return true;
  };

  const render = (body = { type: 'none', content: '' }) => {
    const type = body?.type ?? 'none';
    const content = typeof body?.content === 'string' ? body.content : '';
    currentBodyType = type;

    for (const radio of radioEls) {
      radio.checked = radio.value === type;
    }

    const isNone = type === 'none';
    const isJson = type === 'json';

    if (emptyStateEl) {
      emptyStateEl.hidden = !isNone;
    }

    if (formatBtnEl) {
      formatBtnEl.hidden = !isJson;
    }

    if (textareaEl) {
      textareaEl.hidden = isNone;
      textareaEl.placeholder = isJson ? JSON_PLACEHOLDER : RAW_PLACEHOLDER;
      textareaEl.setAttribute(
        'aria-label',
        isJson ? 'JSON request body payload' : 'Raw text request body payload'
      );
      if (textareaEl.value !== content) {
        textareaEl.value = content;
      }
    }

    if (isJson) {
      syncValidationForJson(content);
    } else {
      renderFeedback(textareaEl, feedbackEl, 'none');
    }
  };

  const handleRadioChange = (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.name !== 'body-type') {
      return;
    }
    if (typeof onTypeChange === 'function') {
      onTypeChange(target.value);
    }
  };

  const handleTextareaInput = (event) => {
    const target = event.currentTarget;
    if (!(target instanceof HTMLTextAreaElement)) {
      return;
    }
    if (typeof onContentChange === 'function') {
      onContentChange(target.value);
    }
    if (currentBodyType === 'json') {
      syncValidationForJson(target.value);
    }
  };

  const formatCurrentJson = () => {
    if (currentBodyType !== 'json' || !textareaEl) {
      return;
    }

    const result = formatJsonText(textareaEl.value, 2);
    if (!result.ok) {
      const validation = validateJsonText(textareaEl.value);
      if (!validation.valid) {
        renderFeedback(
          textareaEl,
          feedbackEl,
          'error',
          `Invalid JSON: ${result.error}`
        );
      } else {
        renderFeedback(textareaEl, feedbackEl, 'info', result.error);
      }
      textareaEl.focus();
      return;
    }

    textareaEl.value = result.formatted;
    if (typeof onContentChange === 'function') {
      onContentChange(result.formatted);
    }
    renderFeedback(textareaEl, feedbackEl, 'success', 'JSON formatted.');
  };

  const handleTextareaKeyDown = (event) => {
    if (
      currentBodyType === 'json' &&
      event.ctrlKey &&
      event.shiftKey &&
      event.key.toLowerCase() === 'f'
    ) {
      event.preventDefault();
      formatCurrentJson();
    }
  };

  for (const radio of radioEls) {
    radio.addEventListener('change', handleRadioChange);
  }

  if (textareaEl) {
    textareaEl.addEventListener('input', handleTextareaInput);
    textareaEl.addEventListener('keydown', handleTextareaKeyDown);
  }

  if (formatBtnEl) {
    formatBtnEl.addEventListener('click', formatCurrentJson);
  }

  return {
    render,
    formatCurrentJson,
    destroy() {
      for (const radio of radioEls) {
        radio.removeEventListener('change', handleRadioChange);
      }
      if (textareaEl) {
        textareaEl.removeEventListener('input', handleTextareaInput);
        textareaEl.removeEventListener('keydown', handleTextareaKeyDown);
      }
      if (formatBtnEl) {
        formatBtnEl.removeEventListener('click', formatCurrentJson);
      }
    },
  };
}
