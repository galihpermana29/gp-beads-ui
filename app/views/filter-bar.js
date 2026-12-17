/**
 * @import { FilterOptions, IssueFilters } from '../data/issue-filters.js'
 */
import { html, nothing } from 'lit-html';
import { EMPTY_FILTERS, NONE, hasFilters } from '../data/issue-filters.js';
import { priority_levels } from '../utils/priority.js';

/**
 * Filters that are the same in every view.
 *
 * @param {IssueFilters} filters
 * @param {FilterOptions} options
 * @param {(patch: Partial<IssueFilters>) => void} onChange
 */
export function filterBarTemplate(filters, options, onChange) {
  return html`
    <input
      type="search"
      class="filter-bar__search"
      placeholder="Search title, text or ID"
      aria-label="Search issues"
      .value=${filters.search}
      @input=${(/** @type {Event} */ ev) =>
        onChange({
          search: /** @type {HTMLInputElement} */ (ev.target).value
        })}
    />
    <div class="filter-bar" role="group" aria-label="Filters">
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
      ${selectTemplate(
        'Label',
        filters.label,
        [
          ['', 'All labels'],
          ...options.labels.map((name) => [name, name]),
          [NONE, 'No label']
        ],
        (label) => onChange({ label })
      )}
      ${selectTemplate(
        'Priority',
        filters.priority,
        [
          ['', 'All priorities'],
          ...priority_levels.map((name, i) => [String(i), name])
        ],
        (priority) => onChange({ priority })
      )}
      ${hasFilters(filters)
        ? html`<button
            type="button"
            class="filter-bar__clear"
            @click=${() => onChange({ ...EMPTY_FILTERS })}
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
  // the view would be filtered without showing why.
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
          html`<option value=${key} .selected=${key === value}>${text}</option>`
      )}
    </select>
  `;
}
