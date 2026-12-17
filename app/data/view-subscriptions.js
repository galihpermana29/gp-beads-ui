/**
 * @import { AppState, ViewName } from '../state.js'
 */
import { debug } from '../utils/logging.js';
import { normalizeStatusFilters } from '../utils/status.js';

/**
 * @typedef {{ type: string, params?: Record<string, string|number|boolean> }} ListSpec
 * @typedef {{ client_id: string, spec: ListSpec, context: string }} ViewList
 */

/** @type {Record<Exclude<ViewName, 'issues'>, ViewList[]>} */
const VIEW_LISTS = {
  'for-you': [
    list('tab:for-you:open', 'all-issues', 'issues'),
    list('tab:for-you:closed', 'closed-issues', 'closed issues')
  ],
  epics: [
    list('tab:epics', 'epics', 'epics'),
    // `bd epic status` has no children, and the children in the details of an
    // epic have no assignee or blockers.
    list('tab:epics:open', 'all-issues', 'issues'),
    list('tab:epics:closed', 'closed-issues', 'closed issues')
  ],
  board: [
    list('tab:board:ready', 'ready-issues', 'board (Ready)'),
    list('tab:board:in-progress', 'in-progress-issues', 'board (In Progress)'),
    list('tab:board:closed', 'closed-issues', 'board (Closed)'),
    list('tab:board:blocked', 'blocked-issues', 'board (Blocked)'),
    // `bd blocked` reports only dependency-blocked issues, so without this list
    // the issues whose stored status is `blocked` appear in no column at all.
    list(
      'tab:board:status-blocked',
      'status-blocked-issues',
      'board (Blocked)'
    ),
    list('tab:board:deferred', 'deferred-issues', 'board (Deferred)')
  ]
};

/**
 * @param {string} client_id
 * @param {string} type
 * @param {string} context - Name for error messages.
 * @returns {ViewList}
 */
function list(client_id, type, context) {
  return { client_id, spec: { type }, context };
}

/**
 * Lists that a view needs.
 *
 * @param {Pick<AppState, 'view' | 'filters'>} state
 * @returns {ViewList[]}
 */
function listsFor(state) {
  return state.view === 'issues'
    ? [list('tab:issues', issuesListType(state.filters), 'issues list')]
    : VIEW_LISTS[state.view];
}

/**
 * A lone status can be served by a dedicated server-side list. A union of
 * several, or a status without such a list, falls back to all issues and lets
 * the view narrow the rows.
 *
 * @param {{ status?: unknown }} filters
 */
function issuesListType(filters) {
  const selected = normalizeStatusFilters(filters?.status);
  if (selected.length === 1) {
    if (selected[0] === 'ready') {
      return 'ready-issues';
    }
    if (selected[0] === 'in_progress') {
      return 'in-progress-issues';
    }
    if (selected[0] === 'closed') {
      return 'closed-issues';
    }
  }
  return 'all-issues';
}

/**
 * Keep exactly the lists of the view on screen subscribed.
 *
 * @param {{ subscribeList: (client_id: string, spec: ListSpec) => Promise<() => Promise<void>> }} subscriptions
 * @param {{ register: (client_id: string, spec: ListSpec) => unknown, unregister: (client_id: string) => void }} stores
 * @param {(err: unknown, context: string) => void} onError
 */
export function createViewSubscriptions(subscriptions, stores, onError) {
  const log = debug('view-subscriptions');

  /**
   * @typedef {{ type: string, unsubscribe: (() => Promise<void>) | null }} Entry
   */

  /** @type {Map<string, Entry>} */
  const active = new Map();

  /**
   * @param {ViewList} wanted
   */
  function start({ client_id, spec, context }) {
    /** @type {Entry} */
    const entry = { type: spec.type, unsubscribe: null };
    active.set(client_id, entry);
    // Register the store first to avoid dropping the initial snapshot.
    stores.register(client_id, spec);
    void subscriptions
      .subscribeList(client_id, spec)
      .then((unsubscribe) => {
        entry.unsubscribe = unsubscribe;
        if (!active.has(client_id)) {
          // The view was left before this list arrived.
          void unsubscribe().catch(() => {});
        }
      })
      .catch((err) => {
        log('subscribe %s failed: %o', client_id, err);
        if (active.get(client_id) === entry) {
          active.delete(client_id);
          onError(err, context);
        }
      });
  }

  /**
   * @param {string} client_id
   */
  function stop(client_id) {
    const entry = active.get(client_id);
    active.delete(client_id);
    void entry?.unsubscribe?.().catch(() => {});
    stores.unregister(client_id);
  }

  return {
    /**
     * @param {Pick<AppState, 'view' | 'filters'>} state
     */
    update(state) {
      const wanted = listsFor(state);
      for (const client_id of [...active.keys()]) {
        if (!wanted.some((it) => it.client_id === client_id)) {
          stop(client_id);
        }
      }
      for (const it of wanted) {
        // The same client id with another type replaces the list on the server.
        if (active.get(it.client_id)?.type !== it.spec.type) {
          start(it);
        }
      }
    },
    /** Drop every list, because the data behind them changed. */
    clear() {
      for (const client_id of [...active.keys()]) {
        stop(client_id);
      }
    }
  };
}
