/**
 * requestConfig.js
 * Manages Request Configuration sub-tabs (Headers, Params, Body, Auth, Settings)
 * and mounts the Headers, Params, Body, Auth, and Settings editors synchronized with store.js.
 */

import { DEFAULT_REQUEST_SETTINGS } from '../data/sampleData.js';
import { createKeyValueEditor } from './keyValueEditor.js';
import { createBodyEditor } from './bodyEditor.js';
import { createAuthEditor } from './authEditor.js';
import { createSettingsEditor } from './settingsEditor.js';

/**
 * Updates active tab button and tab panel visibility inside Request Configuration.
 *
 * @param {HTMLButtonElement[]} tabButtons
 * @param {HTMLElement[]} tabPanels
 * @param {string} activeConfigTab
 */
function renderConfigTabs(tabButtons, tabPanels, activeConfigTab) {
  for (const button of tabButtons) {
    const isActive = button.dataset.configTab === activeConfigTab;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-selected', String(isActive));
    button.tabIndex = isActive ? 0 : -1;
  }

  for (const panel of tabPanels) {
    const controlledBy = panel.getAttribute('aria-labelledby');
    const matchingBtn = tabButtons.find((btn) => btn.id === controlledBy);
    const isActive = matchingBtn?.dataset.configTab === activeConfigTab;
    panel.classList.toggle('is-active', isActive);
    panel.hidden = !isActive;
  }
}

/**
 * Initializes Request Configuration tab switching and the Params editor.
 *
 * @param {object} store - Centralized application store.
 * @returns {() => void} Cleanup function to detach listeners and subscription.
 */
export function initRequestConfig(store) {
  const configPanelEl = document.querySelector('.request-config-panel');
  const tabListEl = configPanelEl?.querySelector('[role="tablist"]') ?? null;
  const tabButtons = tabListEl
    ? Array.from(tabListEl.querySelectorAll('[role="tab"][data-config-tab]'))
    : [];
  const tabPanels = configPanelEl
    ? Array.from(configPanelEl.querySelectorAll('[role="tabpanel"]'))
    : [];

  const headersTbodyEl = document.getElementById('headers-table-body');
  const addHeaderBtnEl = document.getElementById('add-header-btn');
  const paramsTbodyEl = document.getElementById('params-table-body');
  const addParamBtnEl = document.getElementById('add-param-btn');

  const headersEditor = createKeyValueEditor({
    tbodyEl: headersTbodyEl,
    addBtnEl: addHeaderBtnEl,
    idPrefix: 'header',
    rowLabelPrefix: 'header',
    keyPlaceholder: 'Header name',
    valuePlaceholder: 'Header value',
    emptyMessage: 'No headers added yet. Click "+ Add Header" to add one.',
    onAdd: () => store.addHeader(),
    onChange: (headerId, patch) => store.updateHeader(headerId, patch),
    onToggle: (headerId) => store.toggleHeader(headerId),
    onRemove: (headerId) => store.removeHeader(headerId),
  });

  const paramsEditor = createKeyValueEditor({
    tbodyEl: paramsTbodyEl,
    addBtnEl: addParamBtnEl,
    idPrefix: 'param',
    rowLabelPrefix: 'query parameter',
    keyPlaceholder: 'Parameter key',
    valuePlaceholder: 'Parameter value',
    emptyMessage: 'No query parameters yet. Edit the URL or click "+ Add Param" to add one.',
    onAdd: () => store.addParam(),
    onChange: (paramId, patch) => store.updateParam(paramId, patch),
    onToggle: (paramId) => store.toggleParam(paramId),
    onRemove: (paramId) => store.removeParam(paramId),
  });

  const bodyEditor = createBodyEditor({
    onTypeChange: (bodyType) => store.setBodyType(bodyType),
    onContentChange: (content) => store.setBodyContent(content),
  });

  const authEditor = createAuthEditor({
    onTypeChange: (authType) => store.setAuthType(authType),
    onConfigChange: (section, patch) => store.updateAuthConfig(section, patch),
  });

  const settingsEditor = createSettingsEditor({
    onChange: (patch) => store.updateTabSettings(patch),
    onReset: () => store.resetTabSettings(),
  });

  const handleTabClick = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const tabBtn = target.closest('[role="tab"][data-config-tab]');
    if (tabBtn instanceof HTMLElement && tabBtn.dataset.configTab) {
      store.setActiveConfigTab(tabBtn.dataset.configTab);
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
    const currentBtn = target.closest('[role="tab"][data-config-tab]');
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
      const nextTabName = nextBtn.dataset.configTab;
      if (nextTabName) {
        store.setActiveConfigTab(nextTabName);
        nextBtn.focus();
      }
    }
  };

  if (tabListEl) {
    tabListEl.addEventListener('click', handleTabClick);
    tabListEl.addEventListener('keydown', handleTabKeyDown);
  }

  const initialTab = store.getActiveTab();
  renderConfigTabs(tabButtons, tabPanels, initialTab?.activeConfigTab ?? 'headers');
  headersEditor.render(initialTab?.headers ?? []);
  paramsEditor.render(initialTab?.params ?? []);
  bodyEditor.render(initialTab?.body ?? { type: 'none', content: '' });
  authEditor.render(initialTab?.auth ?? { type: 'none' }, initialTab?.id ?? null);
  settingsEditor.render(
    initialTab?.settings ?? DEFAULT_REQUEST_SETTINGS,
    initialTab?.id ?? null
  );

  const unsubscribe = store.subscribe((nextState, prevState, action) => {
    const nextTab = nextState.tabs.find((tab) => tab.id === nextState.activeTabId);
    const prevTab = prevState.tabs.find((tab) => tab.id === prevState.activeTabId);

    if (nextState.activeTabId !== prevState.activeTabId) {
      renderConfigTabs(tabButtons, tabPanels, nextTab?.activeConfigTab ?? 'headers');
      headersEditor.render(nextTab?.headers ?? []);
      paramsEditor.render(nextTab?.params ?? []);
      bodyEditor.render(nextTab?.body ?? { type: 'none', content: '' });
      authEditor.render(nextTab?.auth ?? { type: 'none' }, nextTab?.id ?? null);
      settingsEditor.render(
        nextTab?.settings ?? DEFAULT_REQUEST_SETTINGS,
        nextTab?.id ?? null,
        action
      );
      return;
    }

    if (nextTab?.activeConfigTab !== prevTab?.activeConfigTab) {
      renderConfigTabs(tabButtons, tabPanels, nextTab?.activeConfigTab ?? 'headers');
    }

    if (nextTab?.headers !== prevTab?.headers) {
      headersEditor.render(nextTab?.headers ?? []);
    }

    if (nextTab?.params !== prevTab?.params) {
      paramsEditor.render(nextTab?.params ?? []);
    }

    if (nextTab?.body !== prevTab?.body) {
      bodyEditor.render(nextTab?.body ?? { type: 'none', content: '' });
    }

    if (nextTab?.auth !== prevTab?.auth) {
      authEditor.render(nextTab?.auth ?? { type: 'none' }, nextTab?.id ?? null);
    }

    if (nextTab?.settings !== prevTab?.settings) {
      settingsEditor.render(
        nextTab?.settings ?? DEFAULT_REQUEST_SETTINGS,
        nextTab?.id ?? null,
        action
      );
    }
  });

  return () => {
    unsubscribe();
    headersEditor.destroy();
    paramsEditor.destroy();
    bodyEditor.destroy();
    authEditor.destroy();
    settingsEditor.destroy();
    if (tabListEl) {
      tabListEl.removeEventListener('click', handleTabClick);
      tabListEl.removeEventListener('keydown', handleTabKeyDown);
    }
  };
}
