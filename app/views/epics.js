import { html, render } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';
import {
  filterOptions,
  hasFilters,
  matchesFilters,
  normalizeFilters,
  sameFilters
} from '../data/issue-filters.js';
import { createListSelectors } from '../data/list-selectors.js';
import { createIssueIdRenderer } from '../utils/issue-id-renderer.js';
import { filterBarTemplate } from './filter-bar.js';
import { createIssueRowRenderer } from './issue-row.js';

/**
 * @typedef {{ id: string, title?: string, status?: string, priority?: number, issue_type?: string, assignee?: string, created_at?: number, updated_at?: number }} IssueLite
 */

/**
 * Epics view (push-only):
 * - Derives epic groups from the local issues store (no RPC reads).
 * - Subscribes to `tab:epics` for top-level membership.
 * - Renders children from `tab:epics:open` and `tab:epics:closed`, which have
 *   every field.
 * - When those have no children for an epic yet, expanding it subscribes to
 *   `detail:{id}` and shows the `dependents` from there.
 * - Provides inline edits via mutations; UI re-renders on push.
 *
 * @param {HTMLElement} mount_element
 * @param {{ updateIssue: (input: any) => Promise<any> }} data
 * @param {(id: string) => void} goto_issue - Navigate to issue detail.
 * @param {{ subscribeList: (client_id: string, spec: { type: string, params?: Record<string, string|number|boolean> }) => Promise<() => Promise<void>>, selectors: { getIds: (client_id: string) => string[], count?: (client_id: string) => number } }} [subscriptions]
 * @param {{ snapshotFor?: (client_id: string) => any[], subscribe?: (fn: (client_id?: string) => void) => () => void }} [issue_stores]
 * @param {{ getState: () => any, setState: (patch: any) => void, subscribe: (fn: (s: any) => void) => () => void }} [store]
 */
export function createEpicsView(
  mount_element,
  data,
  goto_issue,
  subscriptions = undefined,
  issue_stores = undefined,
  store = undefined
) {
  let filters = normalizeFilters(store?.getState().filters);
  /** @type {Map<string, any[]>} */
  let children_by_parent = new Map();
  /** @type {any[]} */
  let groups = [];
  /** @type {Set<string>} */
  const expanded = new Set();
  /** @type {Set<string>} */
  const loading = new Set();
  /** @type {Map<string, () => Promise<void>>} */
  const epic_unsubs = new Map();
  // Centralized selection helpers
  const selectors = issue_stores ? createListSelectors(issue_stores) : null;

  /**
   * @param {string | undefined} client_id
   */
  function shouldRefreshForClient(client_id) {
    if (!client_id || client_id.startsWith('tab:epics')) {
      return true;
    }
    if (!client_id.startsWith('detail:')) {
      return false;
    }
    return expanded.has(client_id.slice('detail:'.length));
  }

  // Live re-render on pushes: recompute groups when stores change
  if (selectors) {
    selectors.subscribe((client_id) => {
      if (!shouldRefreshForClient(client_id)) {
        return;
      }
      const had_none = groups.length === 0;
      groups = buildGroupsFromSnapshot();
      doRender();
      // Auto-expand first epic when transitioning from empty to non-empty
      if (had_none && groups.length > 0) {
        const first_id = String(groups[0].epic?.id || '');
        if (first_id && !expanded.has(first_id)) {
          void toggle(first_id);
        }
      }
    });
  }

  // Shared row renderer used for children rows
  const renderRow = createIssueRowRenderer({
    navigate: (id) => goto_issue(id),
    onUpdate: updateInline,
    requestRender: doRender,
    getSelectedId: () => null,
    row_class: 'epic-row'
  });

  function doRender() {
    render(template(), mount_element);
  }

  /** Issues of the open workspace, as far as they arrived. */
  function knownIssues() {
    return selectors
      ? selectors.selectBoardColumnUnion(
          ['tab:epics:open', 'tab:epics:closed'],
          'ready'
        )
      : [];
  }

  /**
   * @param {string} epic_id
   */
  function childrenOf(epic_id) {
    return (
      children_by_parent.get(epic_id) ??
      selectors?.selectEpicChildren(epic_id) ??
      []
    );
  }

  /**
   * @param {Partial<typeof filters>} patch
   */
  function onFiltersChange(patch) {
    filters = { ...filters, ...patch };
    store?.setState({ filters });
    doRender();
  }

  store?.subscribe((state) => {
    const next = normalizeFilters(state.filters);
    if (!sameFilters(next, filters)) {
      filters = next;
      if (state.view === 'epics') {
        doRender();
      }
    }
  });

  function template() {
    const issues = knownIssues();
    children_by_parent = new Map();
    for (const issue of issues) {
      if (issue.parent) {
        const siblings = children_by_parent.get(issue.parent) ?? [];
        children_by_parent.set(issue.parent, [...siblings, issue]);
      }
    }
    // The epics list has no labels, priority or text to filter on.
    const issue_by_id = new Map(issues.map((it) => [it.id, it]));
    const is_filtered = hasFilters(filters);
    const shown = is_filtered
      ? groups.filter(
          ({ epic }) =>
            matchesFilters(issue_by_id.get(epic.id) ?? epic, filters) ||
            childrenOf(epic.id).some((it) => matchesFilters(it, filters))
        )
      : groups;
    return html`
      ${store
        ? html`<div class="panel__header">
            ${filterBarTemplate(
              filters,
              filterOptions(issues),
              onFiltersChange
            )}
          </div>`
        : null}
      ${shown.length === 0
        ? html`<div class="panel__header muted">
            ${is_filtered && groups.length > 0
              ? 'No epics match these filters.'
              : 'No epics found.'}
          </div>`
        : repeat(shown, (group) => String(group.epic?.id || ''), groupTemplate)}
    `;
  }

  /**
   * @param {any} g
   */
  function groupTemplate(g) {
    const epic = g.epic || {};
    const id = String(epic.id || '');
    const children = childrenOf(id);
    const matching = children.filter((it) => matchesFilters(it, filters));
    // When only the epic itself matches, its children are still the answer.
    const list = matching.length > 0 ? matching : children;
    const is_filtered = hasFilters(filters);
    // While filtering, show what was found without another click.
    const is_open = is_filtered || expanded.has(id);
    const is_loading = loading.has(id) && children.length === 0;
    return html`
      <div class="epic-group" data-epic-id=${id}>
        <div
          class="epic-header"
          @click=${() => toggle(id)}
          role="button"
          tabindex="0"
          aria-expanded=${is_open}
        >
          ${createIssueIdRenderer(id, { class_name: 'mono' })}
          <span class="text-truncate" style="margin-left:8px"
            >${epic.title || '(no title)'}</span
          >
          <span
            class="epic-progress"
            style="margin-left:auto; display:flex; align-items:center; gap:8px;"
          >
            <progress
              value=${Number(g.closed_children || 0)}
              max=${Math.max(1, Number(g.total_children || 0))}
            ></progress>
            <span class="muted mono"
              >${g.closed_children}/${g.total_children}</span
            >
          </span>
        </div>
        ${is_open
          ? html`<div class="epic-children">
              ${is_loading
                ? html`<div class="muted">Loading…</div>`
                : list.length === 0
                  ? html`<div class="muted">No issues found</div>`
                  : html`<table class="table">
                      <colgroup>
                        <col style="width: 100px" />
                        <col style="width: 120px" />
                        <col />
                        <col style="width: 120px" />
                        <col style="width: 160px" />
                        <col style="width: 130px" />
                        <col style="width: 80px" />
                      </colgroup>
                      <thead>
                        <tr>
                          <th>ID</th>
                          <th>Type</th>
                          <th>Title</th>
                          <th>Status</th>
                          <th>Assignee</th>
                          <th>Priority</th>
                          <th>Deps</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${repeat(list, (it) => it.id, renderRow)}
                      </tbody>
                    </table>`}
            </div>`
          : null}
      </div>
    `;
  }

  /**
   * @param {string} id
   * @param {{ [k: string]: any }} patch
   */
  async function updateInline(id, patch) {
    try {
      await data.updateIssue({ id, ...patch });
      // Re-render; view will update on subsequent push
      doRender();
    } catch {
      // swallow; UI remains
    }
  }

  /**
   * @param {string} epic_id
   */
  async function toggle(epic_id) {
    if (!expanded.has(epic_id)) {
      expanded.add(epic_id);
      if (children_by_parent.has(epic_id)) {
        doRender();
        return;
      }
      loading.add(epic_id);
      doRender();
      // Subscribe to epic detail; children are rendered from `dependents`
      if (subscriptions && typeof subscriptions.subscribeList === 'function') {
        try {
          // Register store first to avoid dropping the initial snapshot
          try {
            if (issue_stores && /** @type {any} */ (issue_stores).register) {
              /** @type {any} */ (issue_stores).register(`detail:${epic_id}`, {
                type: 'issue-detail',
                params: { id: epic_id }
              });
            }
          } catch {
            // ignore
          }
          const u = await subscriptions.subscribeList(`detail:${epic_id}`, {
            type: 'issue-detail',
            params: { id: epic_id }
          });
          epic_unsubs.set(epic_id, u);
        } catch {
          // ignore subscription failures
        }
      }
      // Mark as not loading after subscribe attempt; membership will stream in
      loading.delete(epic_id);
    } else {
      expanded.delete(epic_id);
      // Unsubscribe when collapsing
      if (epic_unsubs.has(epic_id)) {
        try {
          const u = epic_unsubs.get(epic_id);
          if (u) {
            await u();
          }
        } catch {
          // ignore
        }
        epic_unsubs.delete(epic_id);
        try {
          if (issue_stores && /** @type {any} */ (issue_stores).unregister) {
            /** @type {any} */ (issue_stores).unregister(`detail:${epic_id}`);
          }
        } catch {
          // ignore
        }
      }
    }
    doRender();
  }

  /** Build groups from the current `tab:epics` snapshot. */
  function buildGroupsFromSnapshot() {
    /** @type {IssueLite[]} */
    const epic_entities =
      issue_stores && issue_stores.snapshotFor
        ? /** @type {IssueLite[]} */ (
            issue_stores.snapshotFor('tab:epics') || []
          )
        : [];
    const next_groups = [];
    for (const epic of epic_entities) {
      const dependents = Array.isArray(/** @type {any} */ (epic).dependents)
        ? /** @type {any[]} */ (/** @type {any} */ (epic).dependents)
        : [];
      // Prefer explicit counters when provided by server; otherwise derive
      const has_total = Number.isFinite(
        /** @type {any} */ (epic).total_children
      );
      const has_closed = Number.isFinite(
        /** @type {any} */ (epic).closed_children
      );
      const total = has_total
        ? Number(/** @type {any} */ (epic).total_children) || 0
        : dependents.length;
      let closed = has_closed
        ? Number(/** @type {any} */ (epic).closed_children) || 0
        : 0;
      if (!has_closed) {
        for (const d of dependents) {
          if (String(d.status || '') === 'closed') {
            closed++;
          }
        }
      }
      next_groups.push({
        epic,
        total_children: total,
        closed_children: closed
      });
    }
    return next_groups;
  }

  return {
    async load() {
      groups = buildGroupsFromSnapshot();
      doRender();
      // Auto-expand first epic on screen
      try {
        if (groups.length > 0) {
          const first_id = String(groups[0].epic?.id || '');
          if (first_id && !expanded.has(first_id)) {
            // This will render and load children lazily
            await toggle(first_id);
          }
        }
      } catch {
        // ignore auto-expand failures
      }
    }
  };
}
