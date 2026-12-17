/**
 * @import { ColumnSetting } from '../data/board-columns.js'
 */
import { html, nothing } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';
import { DEFAULT_COLUMN_SETTINGS, findColumn } from '../data/board-columns.js';

/**
 * Button with a menu to show, hide and order the board columns.
 *
 * @param {{
 *   settings: ColumnSetting[],
 *   counts: Map<string, number>,
 *   is_open: boolean,
 *   onToggle: (is_open: boolean) => void,
 *   onChange: (settings: ColumnSetting[]) => void
 * }} options
 */
export function boardColumnMenu({
  settings,
  counts,
  is_open,
  onToggle,
  onChange
}) {
  // An issue in a hidden column is easy to miss, so say that there are some.
  const hidden_count = settings
    .filter(({ is_visible }) => !is_visible)
    .reduce((sum, { id }) => sum + (counts.get(id) ?? 0), 0);

  /**
   * @param {Event} ev
   * @param {number} index
   * @param {number} step
   */
  function move(ev, index, step) {
    const button = /** @type {HTMLButtonElement} */ (ev.currentTarget);
    const next = [...settings];
    const [entry] = next.splice(index, 1);
    next.splice(index + step, 0, entry);
    onChange(next);
    // Moving the row took the focus away. At the end of the list this button
    // is disabled, so the focus goes to the one for the other direction.
    const target = button.disabled
      ? button.parentElement?.querySelector('button:not(:disabled)')
      : button;
    /** @type {HTMLButtonElement | null | undefined} */ (target)?.focus();
  }

  /**
   * @param {string} id
   */
  function toggleVisible(id) {
    onChange(
      settings.map((it) =>
        it.id === id ? { ...it, is_visible: !it.is_visible } : it
      )
    );
  }

  return html`
    <div
      class="column-menu"
      @keydown=${(/** @type {KeyboardEvent} */ ev) => {
        if (ev.key === 'Escape' && is_open) {
          onToggle(false);
          /** @type {HTMLElement} */ (ev.currentTarget)
            .querySelector('button')
            ?.focus();
        }
      }}
    >
      <button
        type="button"
        class="column-menu__button"
        aria-expanded=${is_open ? 'true' : 'false'}
        @click=${() => onToggle(!is_open)}
      >
        Columns${hidden_count > 0
          ? html` <span class="column-menu__hidden"
              >${hidden_count} hidden</span
            >`
          : nothing}
      </button>
      ${is_open
        ? html`<div
            class="column-menu__panel"
            role="group"
            aria-label="Board columns"
          >
            <ul>
              ${repeat(
                settings,
                ({ id }) => id,
                ({ id, is_visible }, index) => {
                  const title = findColumn(id)?.title ?? id;
                  return html`<li>
                    <label>
                      <input
                        type="checkbox"
                        .checked=${is_visible}
                        @change=${() => toggleVisible(id)}
                      />
                      <span>${title}</span>
                      <span class="column-menu__count"
                        >${counts.get(id) ?? 0}</span
                      >
                    </label>
                    <button
                      type="button"
                      aria-label=${`Move ${title} left`}
                      title="Move left"
                      ?disabled=${index === 0}
                      @click=${(/** @type {Event} */ ev) => move(ev, index, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label=${`Move ${title} right`}
                      title="Move right"
                      ?disabled=${index === settings.length - 1}
                      @click=${(/** @type {Event} */ ev) => move(ev, index, 1)}
                    >
                      ↓
                    </button>
                  </li>`;
                }
              )}
            </ul>
            <button
              type="button"
              class="column-menu__reset"
              @click=${() =>
                onChange(DEFAULT_COLUMN_SETTINGS.map((it) => ({ ...it })))}
            >
              Reset to default
            </button>
          </div>`
        : nothing}
    </div>
  `;
}
