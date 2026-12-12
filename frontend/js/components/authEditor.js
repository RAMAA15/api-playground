/**
 * authEditor.js
 * Manages the Request Authentication editor (No Auth, Bearer Token, Basic Auth, API Key)
 * with masked secret fields by default, accessible show/hide toggle, safe DOM APIs,
 * and per-tab store synchronization.
 */

/**
 * Creates a labeled text input field element.
 *
 * @param {object} config
 * @returns {{ wrapper: HTMLDivElement, input: HTMLInputElement }}
 */
function createLabeledInput({
  id,
  label,
  value = '',
  placeholder = '',
  type = 'text',
  fieldName,
}) {
  const wrapper = document.createElement('div');
  wrapper.className = 'form-field';

  const labelEl = document.createElement('label');
  labelEl.className = 'field-label';
  labelEl.htmlFor = id;
  labelEl.textContent = label;

  const input = document.createElement('input');
  input.type = type;
  input.id = id;
  input.className = 'text-input';
  input.value = value;
  input.placeholder = placeholder;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.dataset.authField = fieldName;

  wrapper.append(labelEl, input);
  return { wrapper, input };
}

/**
 * Creates a masked password/token input with an accessible Show/Hide toggle button.
 *
 * @param {object} config
 * @returns {HTMLDivElement}
 */
function createSecretField({
  id,
  label,
  value = '',
  placeholder = '',
  fieldName,
  secretNoun = 'value',
}) {
  const wrapper = document.createElement('div');
  wrapper.className = 'form-field';

  const labelEl = document.createElement('label');
  labelEl.className = 'field-label';
  labelEl.htmlFor = id;
  labelEl.textContent = label;

  const group = document.createElement('div');
  group.className = 'secret-input-group';

  const input = document.createElement('input');
  input.type = 'password';
  input.id = id;
  input.className = 'text-input';
  input.value = value;
  input.placeholder = placeholder;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.dataset.authField = fieldName;

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'secret-toggle-btn';
  toggleBtn.textContent = 'Show';
  toggleBtn.setAttribute('aria-pressed', 'false');
  toggleBtn.setAttribute('aria-label', `Show ${secretNoun}`);
  toggleBtn.setAttribute('aria-controls', id);
  toggleBtn.dataset.secretToggle = id;

  group.append(input, toggleBtn);
  wrapper.append(labelEl, group);
  return wrapper;
}

/**
 * Creates the API Key location select field ('header' or 'query').
 *
 * @param {string} addTo
 * @returns {HTMLDivElement}
 */
function createLocationSelectField(addTo = 'header') {
  const wrapper = document.createElement('div');
  wrapper.className = 'form-field';

  const labelEl = document.createElement('label');
  labelEl.className = 'field-label';
  labelEl.htmlFor = 'auth-api-key-location';
  labelEl.textContent = 'Add To';

  const select = document.createElement('select');
  select.id = 'auth-api-key-location';
  select.className = 'select-input';
  select.dataset.authField = 'addTo';

  const headerOpt = document.createElement('option');
  headerOpt.value = 'header';
  headerOpt.textContent = 'Header';

  const queryOpt = document.createElement('option');
  queryOpt.value = 'query';
  queryOpt.textContent = 'Query Params';

  select.append(headerOpt, queryOpt);
  select.value = addTo === 'query' ? 'query' : 'header';

  wrapper.append(labelEl, select);
  return wrapper;
}

/**
 * Creates the non-sensitive frontend preview disclaimer note.
 *
 * @param {string} text
 * @returns {HTMLParagraphElement}
 */
function createDisclaimerNote(text) {
  const note = document.createElement('p');
  note.className = 'muted-note';
  note.textContent = text;
  return note;
}

/**
 * Mounts the Authentication editor on `#auth-type-select` and `#auth-fields-container`.
 *
 * @param {object} options
 * @param {(authType: string) => void} options.onTypeChange
 * @param {(section: 'bearer' | 'basic' | 'apiKey', patch: object) => void} options.onConfigChange
 * @returns {{ render: (auth: object, tabId?: string) => void, destroy: () => void }}
 */
export function createAuthEditor({ onTypeChange, onConfigChange }) {
  const typeSelectEl = document.getElementById('auth-type-select');
  const containerEl = document.getElementById('auth-fields-container');

  let renderedTabId = null;
  let renderedAuthType = null;

  const rebuildFields = (auth) => {
    if (!containerEl) {
      return;
    }

    const type = auth?.type ?? 'none';
    const fragment = document.createDocumentFragment();

    if (type === 'none') {
      fragment.append(
        createDisclaimerNote(
          'This request does not use authentication. Select an auth type above to configure preview fields.'
        )
      );
    } else if (type === 'bearer') {
      const token = auth?.bearer?.token ?? '';
      fragment.append(
        createSecretField({
          id: 'auth-bearer-token',
          label: 'Token',
          value: token,
          placeholder: 'Enter sample bearer token',
          fieldName: 'token',
          secretNoun: 'bearer token',
        }),
        createDisclaimerNote(
          'Frontend preview only. Masked by default; do not enter real production credentials.'
        )
      );
    } else if (type === 'basic') {
      const username = auth?.basic?.username ?? '';
      const password = auth?.basic?.password ?? '';

      const grid = document.createElement('div');
      grid.className = 'auth-fields-grid';

      const userField = createLabeledInput({
        id: 'auth-basic-username',
        label: 'Username',
        value: username,
        placeholder: 'Enter username',
        fieldName: 'username',
      });

      const passField = createSecretField({
        id: 'auth-basic-password',
        label: 'Password',
        value: password,
        placeholder: 'Enter password',
        fieldName: 'password',
        secretNoun: 'password',
      });

      grid.append(userField.wrapper, passField);
      fragment.append(
        grid,
        createDisclaimerNote(
          'Frontend preview only. Passwords remain masked by default; do not enter real credentials.'
        )
      );
    } else if (type === 'api-key') {
      const key = auth?.apiKey?.key ?? '';
      const value = auth?.apiKey?.value ?? '';
      const addTo = auth?.apiKey?.addTo ?? 'header';

      const grid = document.createElement('div');
      grid.className = 'auth-fields-grid';

      const keyField = createLabeledInput({
        id: 'auth-api-key-name',
        label: 'Key',
        value: key,
        placeholder: 'e.g. X-API-Key',
        fieldName: 'key',
      });

      const valueField = createSecretField({
        id: 'auth-api-key-value',
        label: 'Value',
        value,
        placeholder: 'Enter sample API key',
        fieldName: 'value',
        secretNoun: 'API key value',
      });

      const locationField = createLocationSelectField(addTo);

      grid.append(keyField.wrapper, valueField, locationField);
      fragment.append(
        grid,
        createDisclaimerNote(
          'Frontend preview only. Auth values are stored only in browser state during this stage.'
        )
      );
    }

    containerEl.replaceChildren(fragment);
  };

  const syncFieldValuesInPlace = (auth) => {
    if (!containerEl) {
      return;
    }

    const type = auth?.type ?? 'none';
    if (type === 'bearer') {
      const tokenEl = containerEl.querySelector('[data-auth-field="token"]');
      const nextToken = auth?.bearer?.token ?? '';
      if (tokenEl instanceof HTMLInputElement && tokenEl.value !== nextToken) {
        tokenEl.value = nextToken;
      }
    } else if (type === 'basic') {
      const userEl = containerEl.querySelector('[data-auth-field="username"]');
      const passEl = containerEl.querySelector('[data-auth-field="password"]');
      const nextUser = auth?.basic?.username ?? '';
      const nextPass = auth?.basic?.password ?? '';
      if (userEl instanceof HTMLInputElement && userEl.value !== nextUser) {
        userEl.value = nextUser;
      }
      if (passEl instanceof HTMLInputElement && passEl.value !== nextPass) {
        passEl.value = nextPass;
      }
    } else if (type === 'api-key') {
      const keyEl = containerEl.querySelector('[data-auth-field="key"]');
      const valEl = containerEl.querySelector('[data-auth-field="value"]');
      const locEl = containerEl.querySelector('[data-auth-field="addTo"]');
      const nextKey = auth?.apiKey?.key ?? '';
      const nextVal = auth?.apiKey?.value ?? '';
      const nextLoc = auth?.apiKey?.addTo === 'query' ? 'query' : 'header';
      if (keyEl instanceof HTMLInputElement && keyEl.value !== nextKey) {
        keyEl.value = nextKey;
      }
      if (valEl instanceof HTMLInputElement && valEl.value !== nextVal) {
        valEl.value = nextVal;
      }
      if (locEl instanceof HTMLSelectElement && locEl.value !== nextLoc) {
        locEl.value = nextLoc;
      }
    }
  };

  const render = (auth = { type: 'none' }, tabId = null) => {
    const authType = auth?.type ?? 'none';
    if (typeSelectEl && typeSelectEl.value !== authType) {
      typeSelectEl.value = authType;
    }

    const mustRebuild = tabId !== renderedTabId || authType !== renderedAuthType;
    if (mustRebuild) {
      renderedTabId = tabId;
      renderedAuthType = authType;
      rebuildFields(auth);
      return;
    }

    syncFieldValuesInPlace(auth);
  };

  const handleTypeSelectChange = (event) => {
    const target = event.currentTarget;
    if (target instanceof HTMLSelectElement && typeof onTypeChange === 'function') {
      onTypeChange(target.value);
    }
  };

  const emitFieldUpdate = (target) => {
    if (typeof onConfigChange !== 'function') {
      return;
    }
    const field = target.dataset.authField;
    if (!field) {
      return;
    }

    if (renderedAuthType === 'bearer' && field === 'token') {
      onConfigChange('bearer', { token: target.value });
    } else if (
      renderedAuthType === 'basic' &&
      (field === 'username' || field === 'password')
    ) {
      onConfigChange('basic', { [field]: target.value });
    } else if (
      renderedAuthType === 'api-key' &&
      (field === 'key' || field === 'value' || field === 'addTo')
    ) {
      onConfigChange('apiKey', { [field]: target.value });
    }
  };

  const handleContainerInput = (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.dataset.authField) {
      emitFieldUpdate(target);
    }
  };

  const handleContainerChange = (event) => {
    const target = event.target;
    if (target instanceof HTMLSelectElement && target.dataset.authField) {
      emitFieldUpdate(target);
    }
  };

  const handleContainerClick = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const toggleBtn = target.closest('[data-secret-toggle]');
    if (!(toggleBtn instanceof HTMLButtonElement) || !containerEl) {
      return;
    }
    const targetId = toggleBtn.dataset.secretToggle;
    const escapedId =
      targetId && typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(targetId)
        : targetId;
    const input = escapedId
      ? containerEl.querySelector(`#${escapedId}`)
      : null;
    if (!(input instanceof HTMLInputElement)) {
      return;
    }

    const willShow = input.type === 'password';
    input.type = willShow ? 'text' : 'password';
    toggleBtn.textContent = willShow ? 'Hide' : 'Show';
    toggleBtn.setAttribute('aria-pressed', String(willShow));

    const currentAriaLabel = toggleBtn.getAttribute('aria-label') || 'Show value';
    const nextAriaLabel = willShow
      ? currentAriaLabel.replace(/^Show\b/i, 'Hide')
      : currentAriaLabel.replace(/^Hide\b/i, 'Show');
    toggleBtn.setAttribute('aria-label', nextAriaLabel);
  };

  if (typeSelectEl) {
    typeSelectEl.addEventListener('change', handleTypeSelectChange);
  }
  if (containerEl) {
    containerEl.addEventListener('input', handleContainerInput);
    containerEl.addEventListener('change', handleContainerChange);
    containerEl.addEventListener('click', handleContainerClick);
  }

  return {
    render,
    destroy() {
      if (typeSelectEl) {
        typeSelectEl.removeEventListener('change', handleTypeSelectChange);
      }
      if (containerEl) {
        containerEl.removeEventListener('input', handleContainerInput);
        containerEl.removeEventListener('change', handleContainerChange);
        containerEl.removeEventListener('click', handleContainerClick);
      }
    },
  };
}
