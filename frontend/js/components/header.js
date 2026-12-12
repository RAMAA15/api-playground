/**
 * header.js
 * Manages top header interactions: theme switching and mobile menu trigger state.
 */

/**
 * Applies the active theme to the document root and updates toggle ARIA state.
 *
 * @param {'dark' | 'light'} theme
 * @param {HTMLButtonElement | null} themeToggleBtn
 */
function renderTheme(theme, themeToggleBtn) {
  document.documentElement.setAttribute('data-theme', theme);

  if (!themeToggleBtn) {
    return;
  }

  const isLight = theme === 'light';
  const nextLabel = isLight ? 'Switch to dark theme' : 'Switch to light theme';
  themeToggleBtn.setAttribute('aria-pressed', String(isLight));
  themeToggleBtn.setAttribute('aria-label', nextLabel);
  themeToggleBtn.setAttribute('title', nextLabel);
}

/**
 * Synchronizes the mobile menu button's expanded state with store state.
 *
 * @param {boolean} isOpen
 * @param {HTMLButtonElement | null} mobileMenuBtn
 */
function renderMobileMenuButton(isOpen, mobileMenuBtn) {
  if (!mobileMenuBtn) {
    return;
  }
  mobileMenuBtn.setAttribute('aria-expanded', String(Boolean(isOpen)));
}

/**
 * Initializes header event listeners and subscribes to store updates.
 *
 * @param {object} store - Centralized application store.
 * @returns {() => void} Cleanup function to detach listeners and subscription.
 */
export function initHeader(store) {
  const themeToggleBtn = document.getElementById('theme-toggle');
  const mobileMenuBtn = document.getElementById('mobile-menu-toggle');

  const handleThemeClick = () => {
    store.toggleTheme();
  };

  const handleMobileMenuClick = () => {
    store.toggleMobileSidebar();
  };

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', handleThemeClick);
  }

  if (mobileMenuBtn) {
    mobileMenuBtn.addEventListener('click', handleMobileMenuClick);
  }

  const syncWithState = (state) => {
    renderTheme(state.theme, themeToggleBtn);
    renderMobileMenuButton(state.isMobileSidebarOpen, mobileMenuBtn);
  };

  syncWithState(store.getState());

  const unsubscribe = store.subscribe((nextState, prevState) => {
    if (nextState.theme !== prevState.theme) {
      renderTheme(nextState.theme, themeToggleBtn);
    }
    if (nextState.isMobileSidebarOpen !== prevState.isMobileSidebarOpen) {
      renderMobileMenuButton(nextState.isMobileSidebarOpen, mobileMenuBtn);
    }
  });

  return () => {
    unsubscribe();
    if (themeToggleBtn) {
      themeToggleBtn.removeEventListener('click', handleThemeClick);
    }
    if (mobileMenuBtn) {
      mobileMenuBtn.removeEventListener('click', handleMobileMenuClick);
    }
  };
}
