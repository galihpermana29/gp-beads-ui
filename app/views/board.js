/**
 * @import { BoardColumn } from '../data/board-columns.js'
 * @import { IssueDefaults } from './new-issue-dialog.js'
 * @import { IssueLite } from '../data/list-selectors.js'
 */
import { html, nothing, render } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';
import {
  changesForColumn,
  findColumn,
  readyColumnOf
} from '../data/board-columns.js';
import {
  NONE,
  filterOptions,
  matchesFilters,
  normalizeFilters,
  sameFilters
} from '../data/issue-filters.js';
import { createListSelectors } from '../data/list-selectors.js';
import { cmpClosedDesc, cmpPriorityThenCreated } from '../data/sort.js';
import { columnSettingsOf } from '../state.js';
import { repoLabel } from '../utils/issue-labels.js';
import { debug } from '../utils/logging.js';
import { showToast } from '../utils/toast.js';
import { boardCardContent } from './board-card.js';
import { boardColumnMenu } from './board-column-menu.js';
import { filterBarTemplate } from './filter-bar.js';

const BOARD_CLIENT_IDS = [
  'tab:board:ready',
  'tab:board:blocked',
  'tab:board:status-blocked',
  'tab:board:in-progress',
  'tab:board:closed',
  'tab:board:deferred'
];

/**
 * Create the Board view. The columns come from `board-columns.js`, and each
 * issue is in exactly one of them.
 * Push-only: derives items from per-subscription stores.
 *
 * Sorting rules:
 * - All columns but Closed: priority asc, then created_at asc.
 * - Closed: closed_at desc.
 *
 * @param {HTMLElement} mount_element
 * @param {unknown} _data - Unused (legacy param retained for call-compat)
 * @param {(id: string) => void} gotoIssue - Navigate to issue detail.
 * @param {{ getState: () => any, setState: (patch: any) => void, subscribe?: (fn: (s:any)=>void)=>()=>void }} [store]
 * @param {{ selectors: { getIds: (client_id: string) => string[], count?: (client_id: string) => number } }} [subscriptions]
 * @param {{ snapshotFor?: (client_id: string) => any[], subscribe?: (fn: (client_id?: string) => void) => () => void, subscribeFor?: (client_ids: string | string[], fn: (client_id: string) => void) => () => void }} [issueStores]
 * @param {(type: string, payload: unknown) => Promise<unknown>} [transport] - Transport function for sending updates. Throws when an update fails.
 * @param {(defaults: IssueDefaults) => void} [openNewIssue]
 * @returns {{ load: () => Promise<void>, clear: () => void }}
 */
export function createBoardView(
  mount_element,
  _data,
  gotoIssue,
  store,
  subscriptions = undefined,
  issueStores = undefined,
  transport = undefined,
  openNewIssue = undefined
) {
  const log = debug('views:board');
  /** @type {IssueLite[]} */
  let list_ready = [];
  /** @type {IssueLite[]} */
  let list_blocked = [];
  /** @type {IssueLite[]} */
  let list_in_progress = [];
  /** @type {IssueLite[]} */
  let list_deferred = [];
  /** @type {IssueLite[]} */
  let list_closed = [];
  /** @type {IssueLite[]} */
  let list_closed_raw = [];
  // Centralized selection helpers
  const selectors = issueStores ? createListSelectors(issueStores) : null;

  /**
   * Closed column filter mode.
   * 'today' → items with closed_at since local day start
   * '3' → last 3 days; '7' → last 7 days
   *
   * @type {'today'|'3'|'7'}
   */
  let closed_filter_mode = 'today';
  if (store) {
    try {
      const s = store.getState();
      const cf =
        s && s.board ? String(s.board.closed_filter || 'today') : 'today';
      if (cf === 'today' || cf === '3' || cf === '7') {
        closed_filter_mode = /** @type {any} */ (cf);
      }
    } catch {
      // ignore store init errors
    }
  }

  let filters = normalizeFilters(store?.getState().filters);
  let column_settings = columnSettingsOf(store?.getState() ?? {});
  let is_menu_open = false;
  /** @type {Map<string, string>} */
  let epic_titles = new Map();

  function template() {
    // Use the unfiltered closed list, so a parent that was closed long ago
    // still has a title.
    const options = filterOptions([
      ...list_blocked,
      ...list_ready,
      ...list_in_progress,
      ...list_deferred,
      ...list_closed_raw
    ]);
    epic_titles = new Map(options.epics.map(({ id, title }) => [id, title]));
    const issues_by_column = groupByColumn();
    const shown = column_settings.filter(({ is_visible }) => is_visible);
    return html`
      <div class="board-toolbar">
        ${filterBarTemplate(filters, options, onFiltersChange)}
        ${boardColumnMenu({
          settings: column_settings,
          counts: new Map(
            [...issues_by_column].map(([id, items]) => [id, items.length])
          ),
          is_open: is_menu_open,
          onToggle: setMenuOpen,
          onChange: onColumnsChange
        })}
      </div>
      <div
        class="panel__body board-root"
        style=${`--board-columns: ${shown.length}`}
      >
        ${shown.length === 0
          ? html`<p class="board-empty">
              No columns are shown. Choose some under Columns.
            </p>`
          : repeat(
              shown,
              ({ id }) => id,
              ({ id }) => {
                const column = findColumn(id);
                return column
                  ? columnTemplate(column, issues_by_column.get(id) ?? [])
                  : nothing;
              }
            )}
      </div>
    `;
  }

  /**
   * Filtered issues of every column, hidden columns included.
   *
   * @returns {Map<string, IssueLite[]>}
   */
  function groupByColumn() {
    /** @type {Map<string, IssueLite[]>} */
    const groups = new Map(column_settings.map(({ id }) => [id, []]));
    /** @type {Set<string>} */
    const placed = new Set();
    /**
     * @param {IssueLite[]} items
     * @param {(issue: IssueLite) => string} columnOf
     */
    const place = (items, columnOf) => {
      for (const it of items) {
        if (!placed.has(it.id) && matchesFilters(it, filters)) {
          placed.add(it.id);
          groups.get(columnOf(it))?.push(it);
        }
      }
    };
    place(list_in_progress, () => 'in-progress-col');
    place(list_blocked, () => 'blocked-col');
    place(list_deferred, () => 'deferred-col');
    place(list_ready, readyColumnOf);
    place(list_closed, () => 'closed-col');
    return groups;
  }

  /**
   * @param {Partial<typeof filters>} patch
   */
  function onFiltersChange(patch) {
    filters = { ...filters, ...patch };
    log('filters %o', filters);
    store?.setState({ filters });
    doRender();
  }

  /**
   * @param {boolean} is_open
   */
  function setMenuOpen(is_open) {
    is_menu_open = is_open;
    doRender();
  }

  /**
   * @param {typeof column_settings} settings
   */
  function onColumnsChange(settings) {
    column_settings = settings;
    if (store) {
      const state = store.getState();
      const path = state.workspace?.current?.path ?? '';
      store.setState({
        board: { columns: { ...state.board?.columns, [path]: settings } }
      });
    }
    doRender();
  }

  /**
   * Open the form with what the column and the filters already say.
   *
   * @param {BoardColumn} column
   */
  function onCreate(column) {
    const labels = column.label ? [column.label] : [];
    if (filters.repo !== '' && filters.repo !== NONE) {
      labels.push(repoLabel(filters.repo));
    }
    openNewIssue?.({
      status: column.status,
      labels,
      parent: filters.epic === NONE ? '' : filters.epic
    });
  }

  /**
   * @param {BoardColumn} column
   * @param {IssueLite[]} items
   */
  function columnTemplate(column, items) {
    const { id, title, can_create } = column;
    const item_count = items.length;
    const count_label = item_count === 1 ? '1 issue' : `${item_count} issues`;
    return html`
      <section class="board-column" id=${id}>
        <header
          class="board-column__header"
          id=${id + '-header'}
          role="heading"
          aria-level="2"
        >
          <div class="board-column__title">
            <span class="board-column__title-text">${title}</span>
            <span class="badge board-column__count" aria-label=${count_label}>
              ${item_count}
            </span>
          </div>
          ${id === 'closed-col'
            ? html`<label class="board-closed-filter">
                <span class="visually-hidden">Filter closed issues</span>
                <select
                  id="closed-filter"
                  aria-label="Filter closed issues"
                  @change=${onClosedFilterChange}
                >
                  <option
                    value="today"
                    ?selected=${closed_filter_mode === 'today'}
                  >
                    Today
                  </option>
                  <option value="3" ?selected=${closed_filter_mode === '3'}>
                    Last 3 days
                  </option>
                  <option value="7" ?selected=${closed_filter_mode === '7'}>
                    Last 7 days
                  </option>
                </select>
              </label>`
            : nothing}
          ${can_create && openNewIssue
            ? html`<button
                type="button"
                class="board-column__add"
                aria-label=${`New issue in ${title}`}
                title=${`New issue in ${title}`}
                @click=${() => onCreate(column)}
              >
                +
              </button>`
            : nothing}
        </header>
        <div
          class="board-column__body"
          role="list"
          aria-labelledby=${id + '-header'}
        >
          ${repeat(
            items,
            (it) => it.id,
            (it, index) => cardTemplate(it, title, index === 0)
          )}
        </div>
      </section>
    `;
  }

  /**
   * @param {IssueLite} it
   * @param {string} column_title
   * @param {boolean} is_first
   */
  function cardTemplate(it, column_title, is_first) {
    const title = it.title || '(no title)';
    return html`
      <article
        class="board-card"
        data-issue-id=${it.id}
        role="listitem"
        tabindex=${is_first ? '0' : '-1'}
        aria-label=${`Issue ${title} - Column ${column_title}`}
        draggable="true"
        @click=${(/** @type {MouseEvent} */ ev) => onCardClick(ev, it.id)}
        @dragstart=${(/** @type {DragEvent} */ ev) => onDragStart(ev, it.id)}
        @dragend=${onDragEnd}
      >
        ${boardCardContent(it, {
          epic_title: it.parent ? epic_titles.get(it.parent) || it.parent : ''
        })}
      </article>
    `;
  }

  /** @type {string|null} */
  let dragging_id = null;
  /** Column that the dragged card came from. */
  let dragged_from = '';

  /**
   * Handle card click, ignoring clicks during drag operations.
   *
   * @param {MouseEvent} ev
   * @param {string} id
   */
  function onCardClick(ev, id) {
    // Only navigate if this wasn't a drag operation
    if (!dragging_id) {
      gotoIssue(id);
    }
  }

  /**
   * Handle drag start: store issue id in dataTransfer and add dragging class.
   *
   * @param {DragEvent} ev
   * @param {string} id
   */
  function onDragStart(ev, id) {
    dragging_id = id;
    if (ev.dataTransfer) {
      ev.dataTransfer.setData('text/plain', id);
      ev.dataTransfer.effectAllowed = 'move';
    }
    const target = /** @type {HTMLElement} */ (ev.target);
    dragged_from = target.closest('.board-column')?.id ?? '';
    target.classList.add('board-card--dragging');
    log('dragstart %s', id);
  }

  /**
   * Handle drag end: remove dragging class.
   *
   * @param {DragEvent} ev
   */
  function onDragEnd(ev) {
    const target = /** @type {HTMLElement} */ (ev.target);
    target.classList.remove('board-card--dragging');
    // Clear any highlighted drop target
    clearDropTarget();
    // Clear dragging_id after a short delay to allow click event to check it
    setTimeout(() => {
      dragging_id = null;
    }, 0);
    log('dragend');
  }

  /**
   * Clear the currently highlighted drop target column.
   */
  function clearDropTarget() {
    /** @type {HTMLElement[]} */
    const all_cols = Array.from(
      mount_element.querySelectorAll('.board-column--drag-over')
    );
    for (const c of all_cols) {
      c.classList.remove('board-column--drag-over');
    }
  }

  /**
   * Put an issue in a column, by changing its status and workflow labels.
   *
   * @param {string} issue_id
   * @param {BoardColumn} column
   */
  async function moveIssue(issue_id, column) {
    if (!transport) {
      log('no transport available, move skipped');
      showToast('Cannot move the issue: not connected', 'error');
      return;
    }
    const issue = [
      ...list_in_progress,
      ...list_blocked,
      ...list_deferred,
      ...list_ready,
      ...list_closed
    ].find(({ id }) => id === issue_id);
    if (!issue) {
      log('move of unknown issue %s', issue_id);
      return;
    }
    const changes = changesForColumn(column, issue);
    // Opening an issue does not take away what blocks it.
    const stays_blocked =
      changes.status === 'open' &&
      selectors !== null &&
      selectors
        .selectIssuesFor('tab:board:blocked')
        .some(({ id }) => id === issue_id);
    try {
      log('move %s → %s %o', issue_id, column.id, changes);
      await transport('move-issue', { id: issue_id, ...changes });
      if (stays_blocked) {
        showToast(
          `${issue_id} stays in Blocked until the issues that block it are closed`,
          'info',
          5000
        );
      } else {
        showToast(`Moved to ${column.title}`, 'success', 1500);
      }
    } catch (err) {
      log('move failed: %o', err);
      showToast(`Could not move ${issue_id}`, 'error');
    }
  }

  function doRender() {
    render(template(), mount_element);
  }

  // Delegate keyboard handling from mount_element
  mount_element.addEventListener('keydown', (ev) => {
    const target = ev.target;
    if (!target || !(target instanceof HTMLElement)) {
      return;
    }
    // Do not intercept keys inside editable controls
    const tag = String(target.tagName || '').toLowerCase();
    if (
      tag === 'input' ||
      tag === 'textarea' ||
      tag === 'select' ||
      target.isContentEditable === true
    ) {
      return;
    }
    const card = target.closest('.board-card');
    if (!card) {
      return;
    }
    const key = String(ev.key || '');
    if (key === 'Enter' || key === ' ') {
      ev.preventDefault();
      const id = card.getAttribute('data-issue-id');
      if (id) {
        gotoIssue(id);
      }
      return;
    }
    if (
      key !== 'ArrowUp' &&
      key !== 'ArrowDown' &&
      key !== 'ArrowLeft' &&
      key !== 'ArrowRight'
    ) {
      return;
    }
    ev.preventDefault();
    // Column context
    const col = /** @type {HTMLElement|null} */ (card.closest('.board-column'));
    if (!col) {
      return;
    }
    const body = col.querySelector('.board-column__body');
    if (!body) {
      return;
    }
    /** @type {HTMLElement[]} */
    const cards = Array.from(body.querySelectorAll('.board-card'));
    const idx = cards.indexOf(/** @type {HTMLElement} */ (card));
    if (idx === -1) {
      return;
    }
    if (key === 'ArrowDown' && idx < cards.length - 1) {
      moveFocus(cards[idx], cards[idx + 1]);
      return;
    }
    if (key === 'ArrowUp' && idx > 0) {
      moveFocus(cards[idx], cards[idx - 1]);
      return;
    }
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      // Find adjacent column with at least one card
      /** @type {HTMLElement[]} */
      const cols = Array.from(mount_element.querySelectorAll('.board-column'));
      const col_idx = cols.indexOf(col);
      if (col_idx === -1) {
        return;
      }
      const dir = key === 'ArrowRight' ? 1 : -1;
      let next_idx = col_idx + dir;
      /** @type {HTMLElement|null} */
      let target_col = null;
      while (next_idx >= 0 && next_idx < cols.length) {
        const candidate = cols[next_idx];
        const c_body = /** @type {HTMLElement|null} */ (
          candidate.querySelector('.board-column__body')
        );
        const c_cards = c_body
          ? Array.from(c_body.querySelectorAll('.board-card'))
          : [];
        if (c_cards.length > 0) {
          target_col = candidate;
          break;
        }
        next_idx += dir;
      }
      if (target_col) {
        const first = /** @type {HTMLElement|null} */ (
          target_col.querySelector('.board-column__body .board-card')
        );
        if (first) {
          moveFocus(/** @type {HTMLElement} */ (card), first);
        }
      }
      return;
    }
  });

  // Track the currently highlighted column to avoid flicker
  /** @type {HTMLElement|null} */
  let current_drop_target = null;

  // Delegate drag and drop handling for columns
  mount_element.addEventListener('dragover', (ev) => {
    ev.preventDefault();
    if (ev.dataTransfer) {
      ev.dataTransfer.dropEffect = 'move';
    }
    // Find the column being dragged over
    const target = /** @type {HTMLElement} */ (ev.target);
    const col = /** @type {HTMLElement|null} */ (
      target.closest('.board-column')
    );

    // Only update if we've entered a different column
    if (col && col !== current_drop_target) {
      // Remove highlight from previous column
      if (current_drop_target) {
        current_drop_target.classList.remove('board-column--drag-over');
      }
      // Highlight the new column
      col.classList.add('board-column--drag-over');
      current_drop_target = col;
    }
  });

  mount_element.addEventListener('dragleave', (ev) => {
    const related = /** @type {HTMLElement|null} */ (ev.relatedTarget);
    // Only clear if we're leaving the mount element entirely
    if (!related || !mount_element.contains(related)) {
      if (current_drop_target) {
        current_drop_target.classList.remove('board-column--drag-over');
        current_drop_target = null;
      }
    }
  });

  mount_element.addEventListener('drop', (ev) => {
    ev.preventDefault();
    // Clear the drop target highlight
    if (current_drop_target) {
      current_drop_target.classList.remove('board-column--drag-over');
      current_drop_target = null;
    }

    const target = /** @type {HTMLElement} */ (ev.target);
    const col = target.closest('.board-column');
    if (!col) {
      return;
    }

    const column = findColumn(col.id);
    if (!column) {
      log('drop on unknown column: %s', col.id);
      return;
    }

    const issue_id = ev.dataTransfer?.getData('text/plain');
    if (!issue_id) {
      log('drop without issue id');
      return;
    }

    if (dragged_from === column.id) {
      return;
    }
    void moveIssue(issue_id, column);
  });

  /**
   * @param {HTMLElement} from
   * @param {HTMLElement} to
   */
  function moveFocus(from, to) {
    try {
      from.tabIndex = -1;
      to.tabIndex = 0;
      to.focus();
    } catch {
      // ignore focus errors
    }
  }

  // Sort helpers centralized in app/data/sort.js

  /**
   * Recompute closed list from raw using the current filter and sort.
   */
  function applyClosedFilter() {
    log('applyClosedFilter %s', closed_filter_mode);
    /** @type {IssueLite[]} */
    let items = Array.isArray(list_closed_raw) ? [...list_closed_raw] : [];
    const now = new Date();
    let since_ts = 0;
    if (closed_filter_mode === 'today') {
      const start = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        0,
        0,
        0,
        0
      );
      since_ts = start.getTime();
    } else if (closed_filter_mode === '3') {
      since_ts = now.getTime() - 3 * 24 * 60 * 60 * 1000;
    } else if (closed_filter_mode === '7') {
      since_ts = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    }
    items = items.filter((it) => {
      const s = Number.isFinite(it.closed_at)
        ? /** @type {number} */ (it.closed_at)
        : NaN;
      if (!Number.isFinite(s)) {
        return false;
      }
      return s >= since_ts;
    });
    items.sort(cmpClosedDesc);
    list_closed = items;
  }

  /**
   * @param {Event} ev
   */
  function onClosedFilterChange(ev) {
    try {
      const el = /** @type {HTMLSelectElement} */ (ev.target);
      const v = String(el.value || 'today');
      closed_filter_mode = v === '3' || v === '7' ? v : 'today';
      log('closed filter %s', closed_filter_mode);
      if (store) {
        try {
          store.setState({ board: { closed_filter: closed_filter_mode } });
        } catch {
          // ignore store errors
        }
      }
      applyClosedFilter();
      doRender();
    } catch {
      // ignore
    }
  }

  /**
   * Compose lists from subscriptions + issues store and render.
   */
  function refreshFromStores() {
    try {
      if (selectors) {
        const in_progress = selectors.selectBoardColumn(
          'tab:board:in-progress',
          'in_progress'
        );
        // Blocked is the union of dependency-blocked issues (`bd blocked`)
        // and issues whose stored status is `blocked`; the two are disjoint
        // queries but may overlap, so the selector dedupes by id.
        const blocked = selectors.selectBoardColumnUnion(
          ['tab:board:blocked', 'tab:board:status-blocked'],
          'blocked'
        );
        const ready = selectors.selectBoardColumn('tab:board:ready', 'ready');
        const closed = selectors.selectBoardColumn(
          'tab:board:closed',
          'closed'
        );

        list_deferred = selectors.selectBoardColumn(
          'tab:board:deferred',
          'deferred'
        );
        list_ready = ready;
        list_blocked = blocked;
        list_in_progress = in_progress;
        list_closed_raw = closed;
      }
      applyClosedFilter();
      doRender();
    } catch {
      list_ready = [];
      list_blocked = [];
      list_in_progress = [];
      list_deferred = [];
      list_closed = [];
      doRender();
    }
  }

  // Live updates: recompose on issue store envelopes
  if (selectors) {
    selectors.subscribe(() => {
      try {
        refreshFromStores();
      } catch {
        // ignore
      }
    }, BOARD_CLIENT_IDS);
  }

  // The filters are shared with the other views, and the columns belong to the
  // open workspace.
  store?.subscribe?.((state) => {
    const next_filters = normalizeFilters(state.filters);
    const next_columns = columnSettingsOf(state);
    const is_same =
      sameFilters(next_filters, filters) &&
      JSON.stringify(next_columns) === JSON.stringify(column_settings);
    if (!is_same) {
      filters = next_filters;
      column_settings = next_columns;
      if (state.view === 'board') {
        doRender();
      }
    }
  });

  document.addEventListener('click', (ev) => {
    const target = /** @type {Element} */ (ev.target);
    if (is_menu_open && !target.closest('.column-menu')) {
      setMenuOpen(false);
    }
  });

  return {
    async load() {
      // Compose lists from subscriptions + issues store
      log('load');
      refreshFromStores();
      // If nothing is present yet (e.g., immediately after switching back
      // to the Board and before list-delta arrives), fetch via data layer as
      // a fallback so the board is not empty on initial display.
      try {
        const has_subs = Boolean(subscriptions && subscriptions.selectors);
        /**
         * @param {string} id
         */
        const cnt = (id) => {
          if (!has_subs || !subscriptions) {
            return 0;
          }
          const sel = subscriptions.selectors;
          if (typeof sel.count === 'function') {
            return Number(sel.count(id) || 0);
          }
          try {
            const arr = sel.getIds(id);
            return Array.isArray(arr) ? arr.length : 0;
          } catch {
            return 0;
          }
        };
        const total_items =
          cnt('tab:board:ready') +
          cnt('tab:board:blocked') +
          cnt('tab:board:status-blocked') +
          cnt('tab:board:in-progress') +
          cnt('tab:board:closed') +
          cnt('tab:board:deferred');
        const data = /** @type {any} */ (_data);
        const can_fetch =
          data &&
          typeof data.getReady === 'function' &&
          typeof data.getBlocked === 'function' &&
          typeof data.getInProgress === 'function' &&
          typeof data.getClosed === 'function';
        if (total_items === 0 && can_fetch) {
          log('fallback fetch');
          /** @type {[IssueLite[], IssueLite[], IssueLite[], IssueLite[]]} */
          const [ready_raw, blocked_raw, in_prog_raw, closed_raw] =
            await Promise.all([
              data.getReady().catch(() => []),
              data.getBlocked().catch(() => []),
              data.getInProgress().catch(() => []),
              data.getClosed().catch(() => [])
            ]);
          // Normalize and map unknowns to IssueLite shape
          /** @type {IssueLite[]} */
          let ready = Array.isArray(ready_raw) ? ready_raw.map((it) => it) : [];
          /** @type {IssueLite[]} */
          const blocked = Array.isArray(blocked_raw)
            ? blocked_raw.map((it) => it)
            : [];
          /** @type {IssueLite[]} */
          const in_prog = Array.isArray(in_prog_raw)
            ? in_prog_raw.map((it) => it)
            : [];
          /** @type {IssueLite[]} */
          const closed = Array.isArray(closed_raw)
            ? closed_raw.map((it) => it)
            : [];

          // Remove items from Ready that are already In Progress
          /** @type {Set<string>} */
          const in_progress_ids = new Set(in_prog.map((i) => i.id));
          ready = ready.filter((i) => !in_progress_ids.has(i.id));

          // Sort as per column rules
          ready.sort(cmpPriorityThenCreated);
          blocked.sort(cmpPriorityThenCreated);
          in_prog.sort(cmpPriorityThenCreated);
          list_ready = ready;
          list_blocked = blocked;
          list_in_progress = in_prog;
          list_closed_raw = closed;
          applyClosedFilter();
          doRender();
        }
      } catch {
        // ignore fallback errors
      }
    },
    clear() {
      mount_element.replaceChildren();
      list_ready = [];
      list_blocked = [];
      list_in_progress = [];
      list_deferred = [];
      list_closed = [];
    }
  };
}
