/**
 * @import { BoardFilters, boardFilterOptions } from '../data/board-filters.js'
 */
import { html, nothing } from 'lit-html';
import {
  EMPTY_BOARD_FILTERS,
  NONE,
  hasBoardFilters
} from '../data/board-filters.js';

/**
 * @param {BoardFilters} filters
 * @param {ReturnType<typeof boardFilterOptions>} options
 * @param {(patch: Partial<BoardFilters>) => void} onChange
 */
export function boardFiltersTemplate(filters, options, onChange) {
  return html`
    <div class="board-filters" role="group" aria-label="Board filters">
      ${selectTemplate(
        'Repo',
        filters.repo,
        [
          ['', 'All repos'],
          ...options.repos.map((name) => [name, name]),
          [NONE, 'No repo']
        ],
        (repo) => onChange({ repo })
      )}
      ${selectTemplate(
        'Epic',
        filters.epic,
        [
          ['', 'All epics'],
          ...options.epics.map(({ id, title }) => [id, title]),
          [NONE, 'No epic']
        ],
        (epic) => onChange({ epic })
      )}
      <button
        type="button"
        class="board-filters__agent"
        aria-pressed=${filters.agent ? 'true' : 'false'}
        title="Show only issues with the label ready-for-agent"
        @click=${() => onChange({ agent: !filters.agent })}
      >
        Ready for agent
      </button>
      ${hasBoardFilters(filters)
        ? html`<button
            type="button"
            class="board-filters__clear"
            @click=${() => onChange({ ...EMPTY_BOARD_FILTERS })}
          >
            Clear
          </button>`
        : nothing}
    </div>
  `;
}

/**
 * @param {string} label
 * @param {string} value
 * @param {string[][]} entries - Pairs of value and text.
 * @param {(value: string) => void} onSelect
 */
function selectTemplate(label, value, entries, onSelect) {
  // Keep a saved value visible even when no issue has it right now. Otherwise
  // the board would be filtered without showing why.
  const all = entries.some(([key]) => key === value)
    ? entries
    : [...entries, [value, value]];
  return html`
    <select
      aria-label=${`Filter by ${label.toLowerCase()}`}
      class=${value ? 'is-active' : ''}
      @change=${(/** @type {Event} */ ev) =>
        onSelect(/** @type {HTMLSelectElement} */ (ev.target).value)}
    >
      ${all.map(
        ([key, text]) =>
          html`<option value=${key} ?selected=${key === value}>${text}</option>`
      )}
    </select>
  `;
}
