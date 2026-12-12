/**
 * sidebar.js
 * Manages primary sidebar view navigation, keyboard focus movement, and mobile drawer behavior.
 */

const MOBILE_BREAKPOINT_QUERY = '(max-width: 768px)';

/**
 * Updates active styling and aria-current on sidebar navigation buttons.
 *
 * @param {HTMLButtonElement[]} navButtons
 * @param {string} activeView
 */
function renderActiveNav(navButtons, activeView) {
  for (const button of navButtons) {
    const isActive = button.dataset.navView === activeView;
    button.classList.toggle('is-active', isActive);
    if (isActive) {
      button.setAttribute('aria-current', 'page');
    } else {
      button.removeAttribute('aria-current');
    }
  }
}

/**
 * Shows the active workspace view panel and hides inactive panels.
 *
 * @param {HTMLElement[]} viewPanels
 * @param {string} activeView
 */
function renderActiveViewPanel(viewPanels, activeView) {
  for (const panel of viewPanels) {
    const isActive = panel.dataset.viewPanel === activeView;
    panel.classList.toggle('is-active', isActive);
    panel.hidden = !isActive;
  }
}

/**
 * Updates mobile drawer visibility, inert/ARIA state, and backdrop state.
 *
 * @param {HTMLElement | null} sidebarEl
 * @param {HTMLElement | null} backdropEl
 * @param {boolean} isOpen
 * @param {boolean} isMobileViewport
 */
function renderMobileDrawer(sidebarEl, backdropEl, isOpen, isMobileViewport) {
  const isDrawerOpen = Boolean(isMobileViewport && isOpen);
  if (sidebarEl) {
    sidebarEl.classList.toggle('is-open', isDrawerOpen);
    const isHiddenOffscreen = Boolean(isMobileViewport && !isDrawerOpen);
    if (isHiddenOffscreen) {
      sidebarEl.setAttribute('aria-hidden', 'true');
      sidebarEl.setAttribute('inert', '');
      if ('inert' in sidebarEl) {
        sidebarEl.inert = true;
      }
    } else {
      sidebarEl.removeAttribute('aria-hidden');
      sidebarEl.removeAttribute('inert');
      if ('inert' in sidebarEl) {
        sidebarEl.inert = false;
      }
    }
  }
  if (backdropEl) {
    backdropEl.hidden = !isDrawerOpen;
  }
}

/**
 * Initializes sidebar navigation and responsive mobile drawer interactions.
 *
 * @param {object} store - Centralized application store.
 * @returns {() => void} Cleanup function to detach listeners and subscription.
 */
export function initSidebar(store) {
  const sidebarEl = document.getElementById('app-sidebar');
  const backdropEl = document.getElementById('sidebar-backdrop');
  const mobileMenuBtn = document.getElementById('mobile-menu-toggle');
  const mainWorkbenchEl = document.getElementById('main-workbench');
  const navButtons = Array.from(
    document.querySelectorAll('.nav-item[data-nav-view]')
  );
  const viewPanels = Array.from(
    document.querySelectorAll('[data-view-panel]')
  );
  const mobileMediaQuery = window.matchMedia(MOBILE_BREAKPOINT_QUERY);

  const focusSidebarTarget = () => {
    const activeNavBtn =
      navButtons.find((btn) => btn.classList.contains('is-active')) ??
      navButtons[0];
    if (activeNavBtn) {
      activeNavBtn.focus();
    }
  };

  const handleNavClick = (event) => {
    const button = event.currentTarget;
    const viewName = button.dataset.navView;
    if (viewName) {
      store.setActiveView(viewName);
    }
  };

  const handleNavKeyDown = (event) => {
    if (navButtons.length === 0) {
      return;
    }

    const currentIndex = navButtons.indexOf(event.currentTarget);
    if (currentIndex === -1) {
      return;
    }

    let nextIndex = null;
    if (event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % navButtons.length;
    } else if (event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + navButtons.length) % navButtons.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = navButtons.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      navButtons[nextIndex].focus();
    }
  };

  const handleBackdropClick = () => {
    store.setMobileSidebarOpen(false);
  };

  const handleDocumentKeyDown = (event) => {
    if (event.key === 'Escape' && store.getState().isMobileSidebarOpen) {
      store.setMobileSidebarOpen(false);
    }
  };

  const handleViewportChange = (event) => {
    const isMobile = Boolean(event.matches);
    const isOpen = store.getState().isMobileSidebarOpen;
    if (!isMobile && isOpen) {
      store.setMobileSidebarOpen(false);
      return;
    }
    renderMobileDrawer(sidebarEl, backdropEl, isOpen, isMobile);
  };

  for (const button of navButtons) {
    button.addEventListener('click', handleNavClick);
    button.addEventListener('keydown', handleNavKeyDown);
  }

  if (backdropEl) {
    backdropEl.addEventListener('click', handleBackdropClick);
  }

  document.addEventListener('keydown', handleDocumentKeyDown);
  mobileMediaQuery.addEventListener('change', handleViewportChange);

  const initialState = store.getState();
  const initialIsMobile = mobileMediaQuery.matches;
  if (!initialIsMobile && initialState.isMobileSidebarOpen) {
    store.setMobileSidebarOpen(false);
  }
  renderActiveNav(navButtons, initialState.activeView);
  renderActiveViewPanel(viewPanels, initialState.activeView);
  renderMobileDrawer(
    sidebarEl,
    backdropEl,
    initialState.isMobileSidebarOpen,
    initialIsMobile
  );

  const unsubscribe = store.subscribe((nextState, prevState, action) => {
    if (nextState.activeView !== prevState.activeView) {
      renderActiveNav(navButtons, nextState.activeView);
      renderActiveViewPanel(viewPanels, nextState.activeView);
    }
    if (nextState.isMobileSidebarOpen !== prevState.isMobileSidebarOpen) {
      const isMobile = mobileMediaQuery.matches;
      if (nextState.isMobileSidebarOpen && !isMobile) {
        renderMobileDrawer(sidebarEl, backdropEl, false, false);
        store.setMobileSidebarOpen(false);
        return;
      }

      renderMobileDrawer(
        sidebarEl,
        backdropEl,
        nextState.isMobileSidebarOpen,
        isMobile
      );

      if (nextState.isMobileSidebarOpen && isMobile) {
        focusSidebarTarget();
      } else if (!nextState.isMobileSidebarOpen && prevState.isMobileSidebarOpen) {
        if (action === 'view:set' && mainWorkbenchEl) {
          mainWorkbenchEl.focus();
        } else if (isMobile && mobileMenuBtn) {
          mobileMenuBtn.focus();
        }
      }
    }
  });

  return () => {
    unsubscribe();
    for (const button of navButtons) {
      button.removeEventListener('click', handleNavClick);
      button.removeEventListener('keydown', handleNavKeyDown);
    }
    if (backdropEl) {
      backdropEl.removeEventListener('click', handleBackdropClick);
    }
    document.removeEventListener('keydown', handleDocumentKeyDown);
    mobileMediaQuery.removeEventListener('change', handleViewportChange);
  };
}
