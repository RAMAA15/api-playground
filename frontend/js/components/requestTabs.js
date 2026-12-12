/**
 * requestTabs.js
 * Manages open request tabs: creation, switching, closing, keyboard navigation,
 * and preserving per-tab request fields in the centralized store.
 */

function escapeSelectorValue(value) {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return String(value).replace(/[^a-zA-Z0-9_-]/g, '\\$&');
}

/**
 * Builds a single accessible tab DOM item without using innerHTML.
 *
 * @param {object} tab - Tab state object.
 * @param {boolean} isActive - Whether this tab is currently active.
 * @param {boolean} isOnlyTab - Whether this is the last remaining tab.
 * @returns {HTMLDivElement}
 */
function createTabElement(tab, isActive, isOnlyTab) {
  const wrapper = document.createElement('div');
  wrapper.className = isActive ? 'request-tab-item is-active' : 'request-tab-item';
  wrapper.dataset.tabId = tab.id;

  const tabBtn = document.createElement('button');
  tabBtn.type = 'button';
  tabBtn.setAttribute('role', 'tab');
  tabBtn.id = `request-${tab.id}`;
  tabBtn.className = 'request-tab-btn';
  tabBtn.setAttribute('aria-selected', String(isActive));
  tabBtn.setAttribute('aria-controls', 'request-workbench-body');
  tabBtn.tabIndex = isActive ? 0 : -1;

  const plusSpan = document.createElement('span');
  plusSpan.className = 'tab-plus-icon';
  plusSpan.setAttribute('aria-hidden', 'true');
  plusSpan.textContent = '+';

  const labelSpan = document.createElement('span');
  labelSpan.className = 'tab-label';
  labelSpan.textContent = tab.title;

  tabBtn.append(plusSpan, labelSpan);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'request-tab-close';
  closeBtn.setAttribute('aria-label', `Close ${tab.title} tab`);
  closeBtn.disabled = isOnlyTab;
  if (isOnlyTab) {
    closeBtn.setAttribute('aria-disabled', 'true');
    closeBtn.title = 'Cannot close the last tab';
  } else {
    closeBtn.title = 'Close tab';
  }

  const closeGlyph = document.createElement('span');
  closeGlyph.setAttribute('aria-hidden', 'true');
  closeGlyph.textContent = '×';
  closeBtn.append(closeGlyph);

  wrapper.append(tabBtn, closeBtn);
  return wrapper;
}

/**
 * Renders the full request tab list and updates workbench ARIA association.
 *
 * @param {HTMLElement | null} tabsListEl
 * @param {HTMLElement | null} workbenchBodyEl
 * @param {object[]} tabs
 * @param {string} activeTabId
 */
function renderTabsList(tabsListEl, workbenchBodyEl, tabs, activeTabId) {
  if (!tabsListEl) {
    return;
  }

  const isOnlyTab = tabs.length <= 1;
  const fragment = document.createDocumentFragment();

  for (const tab of tabs) {
    fragment.append(createTabElement(tab, tab.id === activeTabId, isOnlyTab));
  }

  tabsListEl.replaceChildren(fragment);

  if (workbenchBodyEl && activeTabId) {
    workbenchBodyEl.setAttribute('aria-labelledby', `request-${activeTabId}`);
  }
}

/**
 * Initializes request tabs rendering, click/keyboard controls, and store sync.
 *
 * @param {object} store - Centralized application store.
 * @returns {() => void} Cleanup function to detach listeners and subscription.
 */
export function initRequestTabs(store) {
  const tabsListEl = document.getElementById('request-tabs-list');
  const addTabBtn = document.getElementById('add-request-tab');
  const workbenchBodyEl = document.getElementById('request-workbench-body');
  const urlInputEl = document.getElementById('request-url');

  const focusTabButton = (tabId) => {
    if (!tabsListEl || !tabId) {
      return;
    }
    const targetBtn = tabsListEl.querySelector(`#request-${escapeSelectorValue(tabId)}`);
    if (targetBtn instanceof HTMLElement) {
      targetBtn.focus();
    }
  };

  const handleTabsClick = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }

    const closeBtn = target.closest('.request-tab-close');
    if (closeBtn) {
      const tabItem = closeBtn.closest('.request-tab-item[data-tab-id]');
      const tabId = tabItem?.dataset.tabId;
      if (tabId && store.closeTab(tabId)) {
        focusTabButton(store.getState().activeTabId);
      }
      return;
    }

    const tabBtn = target.closest('.request-tab-btn');
    if (tabBtn) {
      const tabItem = tabBtn.closest('.request-tab-item[data-tab-id]');
      const tabId = tabItem?.dataset.tabId;
      if (tabId) {
        store.setActiveTab(tabId);
      }
    }
  };

  const handleTabsKeyDown = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const currentBtn = target.closest('.request-tab-btn');
    if (!currentBtn || !tabsListEl) {
      return;
    }

    const tabButtons = Array.from(tabsListEl.querySelectorAll('.request-tab-btn'));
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
      const nextTabId = nextBtn.closest('.request-tab-item[data-tab-id]')?.dataset.tabId;
      if (nextTabId) {
        store.setActiveTab(nextTabId);
        focusTabButton(nextTabId);
      }
    }
  };

  const handleAddTabClick = () => {
    const created = store.addTab();
    if (tabsListEl && created?.id) {
      const createdItem = tabsListEl.querySelector(
        `.request-tab-item[data-tab-id="${escapeSelectorValue(created.id)}"]`
      );
      if (createdItem && typeof createdItem.scrollIntoView === 'function') {
        createdItem.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
    if (urlInputEl) {
      urlInputEl.focus();
    }
  };

  if (tabsListEl) {
    tabsListEl.addEventListener('click', handleTabsClick);
    tabsListEl.addEventListener('keydown', handleTabsKeyDown);
  }

  if (addTabBtn) {
    addTabBtn.addEventListener('click', handleAddTabClick);
  }

  const initialState = store.getState();
  renderTabsList(tabsListEl, workbenchBodyEl, initialState.tabs, initialState.activeTabId);

  const unsubscribe = store.subscribe((nextState, prevState, action) => {
    const tabStructureChanged =
      action === 'tabs:add' ||
      action === 'tabs:close' ||
      action === 'tabs:select' ||
      nextState.tabs.length !== prevState.tabs.length ||
      nextState.activeTabId !== prevState.activeTabId;

    if (tabStructureChanged) {
      renderTabsList(tabsListEl, workbenchBodyEl, nextState.tabs, nextState.activeTabId);
    }
  });

  return () => {
    unsubscribe();
    if (tabsListEl) {
      tabsListEl.removeEventListener('click', handleTabsClick);
      tabsListEl.removeEventListener('keydown', handleTabsKeyDown);
    }
    if (addTabBtn) {
      addTabBtn.removeEventListener('click', handleAddTabClick);
    }
  };
}
