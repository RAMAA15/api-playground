/**
 * keyValueEditor.js
 * Reusable, accessible key-value table editor using safe DOM APIs (no innerHTML).
 * Reconciles rows by item.id so typing never steals focus or resets cursor position.
 */

/**
 * Creates a single table row element for a key-value item.
 *
 * @param {object} item
 * @param {number} index
 * @param {object} config
 * @returns {HTMLTableRowElement}
 */
function createRowElement(item, index, config) {
  const { idPrefix, rowLabelPrefix, keyPlaceholder, valuePlaceholder } = config;
  const isEnabled = item.enabled !== false;

  const tr = document.createElement('tr');
  tr.className = isEnabled ? 'kv-row' : 'kv-row is-disabled';
  tr.dataset.rowId = item.id;

  // Enable/Disable Checkbox Cell
  const checkCell = document.createElement('td');
  checkCell.className = 'kv-check-cell';

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = `${idPrefix}-enabled-${item.id}`;
  checkbox.className = 'kv-checkbox';
  checkbox.checked = isEnabled;
  checkbox.setAttribute('aria-label', `Enable ${rowLabelPrefix} ${index + 1}`);
  checkCell.append(checkbox);

  // Key Cell
  const keyCell = document.createElement('td');
  const keyLabel = document.createElement('label');
  keyLabel.className = 'sr-only';
  keyLabel.htmlFor = `${idPrefix}-key-${item.id}`;
  keyLabel.textContent = `${rowLabelPrefix} key ${index + 1}`;

  const keyInput = document.createElement('input');
  keyInput.type = 'text';
  keyInput.id = `${idPrefix}-key-${item.id}`;
  keyInput.className = 'kv-input';
  keyInput.dataset.field = 'key';
  keyInput.value = item.key ?? '';
  keyInput.placeholder = keyPlaceholder;
  keyInput.autocomplete = 'off';
  keyInput.spellcheck = false;
  keyCell.append(keyLabel, keyInput);

  // Value Cell
  const valueCell = document.createElement('td');
  const valueLabel = document.createElement('label');
  valueLabel.className = 'sr-only';
  valueLabel.htmlFor = `${idPrefix}-value-${item.id}`;
  valueLabel.textContent = `${rowLabelPrefix} value ${index + 1}`;

  const valueInput = document.createElement('input');
  valueInput.type = 'text';
  valueInput.id = `${idPrefix}-value-${item.id}`;
  valueInput.className = 'kv-input';
  valueInput.dataset.field = 'value';
  valueInput.value = item.value ?? '';
  valueInput.placeholder = valuePlaceholder;
  valueInput.autocomplete = 'off';
  valueInput.spellcheck = false;
  valueCell.append(valueLabel, valueInput);

  // Remove Button Cell
  const actionCell = document.createElement('td');
  actionCell.className = 'kv-action-cell';

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'kv-remove-btn';
  removeBtn.setAttribute('aria-label', `Remove ${rowLabelPrefix} ${index + 1}`);
  removeBtn.title = `Remove ${rowLabelPrefix}`;

  const removeGlyph = document.createElement('span');
  removeGlyph.setAttribute('aria-hidden', 'true');
  removeGlyph.textContent = '×';
  removeBtn.append(removeGlyph);
  actionCell.append(removeBtn);

  tr.append(checkCell, keyCell, valueCell, actionCell);
  return tr;
}

/**
 * Updates an existing row element in place without recreating inputs.
 *
 * @param {HTMLTableRowElement} tr
 * @param {object} item
 * @param {number} index
 * @param {string} rowLabelPrefix
 */
function updateRowElement(tr, item, index, rowLabelPrefix) {
  const isEnabled = item.enabled !== false;
  tr.classList.toggle('is-disabled', !isEnabled);

  const checkbox = tr.querySelector('.kv-checkbox');
  if (checkbox instanceof HTMLInputElement) {
    if (checkbox.checked !== isEnabled) {
      checkbox.checked = isEnabled;
    }
    checkbox.setAttribute('aria-label', `Enable ${rowLabelPrefix} ${index + 1}`);
  }

  const keyInput = tr.querySelector('input[data-field="key"]');
  if (keyInput instanceof HTMLInputElement && keyInput.value !== (item.key ?? '')) {
    keyInput.value = item.key ?? '';
  }

  const valueInput = tr.querySelector('input[data-field="value"]');
  if (valueInput instanceof HTMLInputElement && valueInput.value !== (item.value ?? '')) {
    valueInput.value = item.value ?? '';
  }

  const removeBtn = tr.querySelector('.kv-remove-btn');
  if (removeBtn instanceof HTMLButtonElement) {
    removeBtn.setAttribute('aria-label', `Remove ${rowLabelPrefix} ${index + 1}`);
  }
}

/**
 * Renders the empty-state table row cleanly.
 *
 * @param {string} emptyMessage
 * @returns {HTMLTableRowElement}
 */
function createEmptyRowElement(emptyMessage) {
  const tr = document.createElement('tr');
  tr.className = 'kv-empty-row';

  const td = document.createElement('td');
  td.colSpan = 4;
  td.className = 'kv-empty-cell';
  td.textContent = emptyMessage;

  tr.append(td);
  return tr;
}

/**
 * Mounts a reusable key-value editor with delegated events and in-place row reconciliation.
 *
 * @param {object} options
 * @returns {{ render: (items: object[]) => void, focusRowKey: (rowId: string) => void, destroy: () => void }}
 */
export function createKeyValueEditor(options) {
  const {
    tbodyEl,
    addBtnEl,
    idPrefix = 'kv',
    rowLabelPrefix = 'item',
    keyPlaceholder = 'Key',
    valuePlaceholder = 'Value',
    emptyMessage = 'No items added yet.',
    onAdd,
    onChange,
    onToggle,
    onRemove,
  } = options;

  const rowConfig = {
    idPrefix,
    rowLabelPrefix,
    keyPlaceholder,
    valuePlaceholder,
  };

  const render = (items = []) => {
    if (!tbodyEl) {
      return;
    }

    const safeItems = Array.isArray(items) ? items : [];
    if (safeItems.length === 0) {
      tbodyEl.replaceChildren(createEmptyRowElement(emptyMessage));
      return;
    }

    const existingRowsById = new Map();
    for (const child of Array.from(tbodyEl.children)) {
      if (child instanceof HTMLTableRowElement && child.dataset.rowId) {
        existingRowsById.set(child.dataset.rowId, child);
      } else {
        child.remove();
      }
    }

    const desiredIds = new Set(safeItems.map((item) => item.id));
    for (const [rowId, rowEl] of existingRowsById.entries()) {
      if (!desiredIds.has(rowId)) {
        rowEl.remove();
        existingRowsById.delete(rowId);
      }
    }

    safeItems.forEach((item, index) => {
      let rowEl = existingRowsById.get(item.id);
      if (rowEl) {
        updateRowElement(rowEl, item, index, rowLabelPrefix);
      } else {
        rowEl = createRowElement(item, index, rowConfig);
      }

      const currentAtIndex = tbodyEl.children[index] ?? null;
      if (currentAtIndex !== rowEl) {
        tbodyEl.insertBefore(rowEl, currentAtIndex);
      }
    });
  };

  const focusRowKey = (rowId) => {
    if (!tbodyEl || !rowId) {
      return;
    }
    const row = Array.from(tbodyEl.children).find(
      (child) => child instanceof HTMLTableRowElement && child.dataset.rowId === rowId
    );
    const keyInput = row?.querySelector('input[data-field="key"]');
    if (keyInput instanceof HTMLElement) {
      keyInput.focus();
    }
  };

  const handleTbodyInput = (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    const field = target.dataset.field;
    if (field !== 'key' && field !== 'value') {
      return;
    }
    const rowEl = target.closest('tr[data-row-id]');
    const rowId = rowEl?.dataset.rowId;
    if (rowId && typeof onChange === 'function') {
      onChange(rowId, { [field]: target.value });
    }
  };

  const handleTbodyChange = (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !target.classList.contains('kv-checkbox')) {
      return;
    }
    const rowEl = target.closest('tr[data-row-id]');
    const rowId = rowEl?.dataset.rowId;
    if (rowId && typeof onToggle === 'function') {
      onToggle(rowId);
    }
  };

  const handleTbodyClick = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const removeBtn = target.closest('.kv-remove-btn');
    if (!removeBtn) {
      return;
    }
    const rowEl = removeBtn.closest('tr[data-row-id]');
    const rowId = rowEl?.dataset.rowId;
    if (!rowId || typeof onRemove !== 'function') {
      return;
    }

    const nextFocusTarget =
      rowEl.nextElementSibling?.querySelector('input[data-field="key"]') ??
      rowEl.previousElementSibling?.querySelector('input[data-field="key"]') ??
      addBtnEl;

    onRemove(rowId);

    if (nextFocusTarget instanceof HTMLElement) {
      nextFocusTarget.focus();
    }
  };

  const handleAddClick = () => {
    if (typeof onAdd !== 'function') {
      return;
    }
    const created = onAdd();
    if (created?.id) {
      focusRowKey(created.id);
    }
  };

  if (tbodyEl) {
    tbodyEl.addEventListener('input', handleTbodyInput);
    tbodyEl.addEventListener('change', handleTbodyChange);
    tbodyEl.addEventListener('click', handleTbodyClick);
  }

  if (addBtnEl) {
    addBtnEl.addEventListener('click', handleAddClick);
  }

  return {
    render,
    focusRowKey,
    destroy() {
      if (tbodyEl) {
        tbodyEl.removeEventListener('input', handleTbodyInput);
        tbodyEl.removeEventListener('change', handleTbodyChange);
        tbodyEl.removeEventListener('click', handleTbodyClick);
      }
      if (addBtnEl) {
        addBtnEl.removeEventListener('click', handleAddClick);
      }
    },
  };
}
