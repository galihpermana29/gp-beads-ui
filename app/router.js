/**
 * @import { ViewName } from './state.js'
 */
import { filtersFromParams } from './data/issue-filters.js';
import { VIEW_NAMES, issueHashFor, viewHashFor } from './utils/issue-url.js';
import { debug } from './utils/logging.js';

/**
 * Hash-based router for tabs and deep-linked issue ids.
 */

/**
 * Parse an application hash and extract the selected issue id.
 * Supports canonical form "#/(issues|epics|board)?issue=<id>" and legacy
 * "#/issue/<id>" which we will rewrite to the canonical form.
 *
 * @param {string} hash
 * @returns {string | null}
 */
export function parseHash(hash) {
  const h = String(hash || '');
  // Extract the fragment sans leading '#'
  const frag = h.startsWith('#') ? h.slice(1) : h;
  const qIndex = frag.indexOf('?');
  const query = qIndex >= 0 ? frag.slice(qIndex + 1) : '';
  if (query) {
    const params = new URLSearchParams(query);
    const id = params.get('issue');
    if (id) {
      return decodeURIComponent(id);
    }
  }
  // Legacy pattern: #/issue/<id>
  const m = /^\/issue\/([^\s?#]+)/.exec(frag);
  return m && m[1] ? decodeURIComponent(m[1]) : null;
}

/**
 * Parse the current view from hash.
 *
 * @param {string} hash
 * @returns {ViewName}
 */
export function parseView(hash) {
  const name = /^#\/([a-z-]+)/.exec(String(hash || ''))?.[1];
  // Default to issues (also covers unknown/empty)
  return VIEW_NAMES.find((view) => view === name) ?? 'issues';
}

/**
 * Filters in the hash, or null when it has none.
 *
 * @param {string} hash
 */
export function parseFilters(hash) {
  const query = String(hash || '').split('?')[1] ?? '';
  return filtersFromParams(new URLSearchParams(query));
}

/**
 * @param {{ getState: () => any, setState: (patch: any) => void, subscribe: (fn: () => void) => () => void }} store
 */
export function createHashRouter(store) {
  const log = debug('router');
  /** @type {(() => void) | null} */
  let unsubscribe = null;
  /** @type {(ev?: HashChangeEvent) => any} */
  const onHashChange = () => {
    const hash = window.location.hash || '';
    // Rewrite legacy #/issue/<id> to canonical #/issues?issue=<id>
    const legacyMatch = /^#\/issue\/([^\s?#]+)/.exec(hash);
    if (legacyMatch && legacyMatch[1]) {
      const id = decodeURIComponent(legacyMatch[1]);
      // Update state immediately for consumers expecting sync selection
      store.setState({ selected_id: id, view: 'issues' });
      const next = `#/issues?issue=${encodeURIComponent(id)}`;
      if (window.location.hash !== next) {
        window.location.hash = next;
        return; // will trigger handler again
      }
    }
    const id = parseHash(hash);
    const view = parseView(hash);
    log('hash change → view=%s id=%s', view, id);
    const filters = parseFilters(hash);
    // A link without filters leaves the current ones alone.
    store.setState({ selected_id: id, view, ...(filters ? { filters } : {}) });
  };

  /**
   * Keep the address in step with the filters, without a step in the history
   * for every letter that is typed.
   */
  function syncAddress() {
    const { view, selected_id, filters } = store.getState();
    const next = viewHashFor(view, selected_id, filters);
    if (
      parseView(window.location.hash) === view &&
      parseHash(window.location.hash) === selected_id &&
      window.location.hash !== next
    ) {
      window.history.replaceState(null, '', next);
    }
  }

  return {
    start() {
      window.addEventListener('hashchange', onHashChange);
      onHashChange();
      syncAddress();
      unsubscribe = store.subscribe(syncAddress);
    },
    stop() {
      unsubscribe?.();
      window.removeEventListener('hashchange', onHashChange);
    },
    /**
     * @param {string} id
     */
    gotoIssue(id) {
      // Keep current view in hash and append issue param via helper
      const s = store.getState ? store.getState() : { view: 'issues' };
      const view = s.view || 'issues';
      const next = issueHashFor(view, id, s.filters);
      log('goto issue %s (view=%s)', id, view);
      if (window.location.hash !== next) {
        window.location.hash = next;
      } else {
        // Force state update even if hash is the same
        store.setState({ selected_id: id, view });
      }
    },
    /**
     * Navigate to a top-level view.
     *
     * @param {ViewName} view
     */
    gotoView(view) {
      const s = store.getState ? store.getState() : { selected_id: null };
      const id = s.selected_id;
      const next = viewHashFor(view, id, s.filters);
      log('goto view %s (id=%s)', view, id || '');
      if (window.location.hash !== next) {
        window.location.hash = next;
      } else {
        store.setState({ view, selected_id: null });
      }
    }
  };
}
