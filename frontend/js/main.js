/**
 * main.js
 * Application entry point for API Playground frontend.
 * Wires centralized state and UI foundation modules with safe single-init guarding
 * and cleanup retention.
 */

import { store } from './state/store.js';
import { initHeader } from './components/header.js';
import { initSidebar } from './components/sidebar.js';
import { initRequestTabs } from './components/requestTabs.js';
import { initRequestBuilder } from './components/requestBuilder.js';
import { initRequestConfig } from './components/requestConfig.js';
import { initResponseViewer } from './components/responseViewer.js';
import { initHistory } from './components/history.js';

/** @type {Array<() => void> | null} */
let activeCleanups = null;

/**
 * Tears down all currently initialized frontend modules in reverse order.
 */
export function destroyApp() {
  if (!activeCleanups) {
    return;
  }

  const cleanups = activeCleanups;
  activeCleanups = null;

  for (let i = cleanups.length - 1; i >= 0; i -= 1) {
    const cleanup = cleanups[i];
    if (typeof cleanup === 'function') {
      cleanup();
    }
  }
}

/**
 * Initializes all frontend modules once and retains their cleanup callbacks.
 * Calling initApp() while already initialized is a safe no-op returning destroyApp.
 *
 * @param {object} [targetStore=store]
 * @returns {() => void} Cleanup function
 */
export function initApp(targetStore = store) {
  if (activeCleanups !== null) {
    return destroyApp;
  }

  const cleanups = [];
  try {
    cleanups.push(initHeader(targetStore));
    cleanups.push(initSidebar(targetStore));
    cleanups.push(initRequestTabs(targetStore));
    cleanups.push(initRequestBuilder(targetStore));
    cleanups.push(initRequestConfig(targetStore));
    cleanups.push(initResponseViewer(targetStore));
    cleanups.push(initHistory(targetStore));
    activeCleanups = cleanups;
  } catch (error) {
    for (let i = cleanups.length - 1; i >= 0; i -= 1) {
      if (typeof cleanups[i] === 'function') {
        cleanups[i]();
      }
    }
    activeCleanups = null;
    console.error('Failed to initialize API Playground frontend:', error);
  }

  return destroyApp;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initApp(store), {
      once: true,
    });
  } else {
    initApp(store);
  }
}
