/**
 * Minimal app state store with subscription.
 */
import { normalizeColumnSettings } from './data/board-columns.js';
import { normalizeFilters, sameFilters } from './data/issue-filters.js';
import { ISSUE_TYPES } from './utils/issue-type.js';
import { debug } from './utils/logging.js';
import { normalizeStatusFilters, sameStatusFilters } from './utils/status.js';

/**
 * @import { StatusFilter } from './utils/status.js'
 * @import { IssueFilters } from './data/issue-filters.js'
 * @import { ColumnSetting } from './data/board-columns.js'
 */

/**
 * The status filter is a selection, not a single value: either exactly
 * `['ready']` or a subset of the stored statuses. An empty selection means
 * "all issues".
 *
 * The status and the types only apply to the Issues view; the other filters are
 * shared by every view.
 *
 * @typedef {{ status: StatusFilter[], type: string[] } & IssueFilters} Filters
 */

/**
 * @typedef {'for-you'|'issues'|'epics'|'board'} ViewName
 */

/**
 * @typedef {'today'|'3'|'7'} ClosedFilter
 */

/**
 * Column settings are kept per workspace path, because projects use different
 * labels.
 *
 * @typedef {{ closed_filter: ClosedFilter, columns: Record<string, ColumnSetting[]> }} BoardState
 */

/**
 * @typedef {Object} WorkspaceInfo
 * @property {string} path - Full path to workspace
 * @property {string} database - Path to the database file
 * @property {number} [pid] - Process ID of the daemon
 * @property {string} [version] - Version of beads
 */

/**
 * @typedef {Object} WorkspaceState
 * @property {WorkspaceInfo | null} current - Currently active workspace
 * @property {WorkspaceInfo[]} available - All available workspaces
 */

/**
 * @typedef {{ selected_id: string | null, view: ViewName, filters: Filters, board: BoardState, workspace: WorkspaceState }} AppState
 */

/**
 * Read the selected types. An older version saved one type as a string.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
export function normalizeTypeFilters(value) {
  const types = Array.isArray(value) ? value : [value];
  return ISSUE_TYPES.filter((type) => types.includes(type));
}

/**
 * Column settings for the open workspace.
 *
 * @param {Partial<AppState>} state
 */
export function columnSettingsOf(state) {
  const path = state.workspace?.current?.path ?? '';
  return normalizeColumnSettings(state.board?.columns?.[path]);
}

/**
 * Create a simple store for application state.
 *
 * @param {Partial<Omit<AppState, 'filters'>> & { filters?: Partial<Filters> }} [initial]
 * @returns {{ getState: () => AppState, setState: (patch: { selected_id?: string | null, view?: ViewName, filters?: Partial<Filters>, board?: Partial<BoardState>, workspace?: Partial<WorkspaceState> }) => void, subscribe: (fn: (s: AppState) => void) => () => void }}
 */
export function createStore(initial = {}) {
  const log = debug('state');
  /** @type {AppState} */
  let state = {
    selected_id: initial.selected_id ?? null,
    view: initial.view ?? 'issues',
    filters: {
      ...normalizeFilters(initial.filters),
      status: normalizeStatusFilters(initial.filters?.status),
      type: normalizeTypeFilters(initial.filters?.type)
    },
    board: {
      columns: initial.board?.columns ?? {},
      closed_filter:
        initial.board?.closed_filter === '3' ||
        initial.board?.closed_filter === '7' ||
        initial.board?.closed_filter === 'today'
          ? initial.board?.closed_filter
          : 'today'
    },
    workspace: {
      current: initial.workspace?.current ?? null,
      available: initial.workspace?.available ?? []
    }
  };

  /** @type {Set<(s: AppState) => void>} */
  const subs = new Set();

  function emit() {
    for (const fn of Array.from(subs)) {
      try {
        fn(state);
      } catch {
        // ignore
      }
    }
  }

  return {
    getState() {
      return state;
    },
    /**
     * Update state. Nested filters can be partial.
     *
     * @param {{ selected_id?: string | null, filters?: Partial<Filters>, board?: Partial<BoardState>, workspace?: Partial<WorkspaceState> }} patch
     */
    setState(patch) {
      /** @type {AppState} */
      const next = {
        ...state,
        ...patch,
        filters: {
          ...state.filters,
          ...(patch.filters || {}),
          status:
            patch.filters && 'status' in patch.filters
              ? normalizeStatusFilters(patch.filters.status)
              : state.filters.status,
          type:
            patch.filters && 'type' in patch.filters
              ? normalizeTypeFilters(patch.filters.type)
              : state.filters.type
        },
        board: { ...state.board, ...(patch.board || {}) },
        workspace: {
          current:
            patch.workspace?.current !== undefined
              ? patch.workspace.current
              : state.workspace.current,
          available:
            patch.workspace?.available !== undefined
              ? patch.workspace.available
              : state.workspace.available
        }
      };
      // Avoid emitting if nothing changed (shallow compare)
      const workspace_changed =
        next.workspace.current?.path !== state.workspace.current?.path ||
        next.workspace.available.length !== state.workspace.available.length;
      if (
        next.selected_id === state.selected_id &&
        next.view === state.view &&
        sameStatusFilters(next.filters.status, state.filters.status) &&
        sameFilters(next.filters, state.filters) &&
        next.filters.type.join() === state.filters.type.join() &&
        next.board.closed_filter === state.board.closed_filter &&
        next.board.columns === state.board.columns &&
        !workspace_changed
      ) {
        return;
      }
      state = next;
      log('state change %o', {
        selected_id: state.selected_id,
        view: state.view,
        filters: state.filters,
        board: state.board,
        workspace: state.workspace.current?.path
      });
      emit();
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    }
  };
}
