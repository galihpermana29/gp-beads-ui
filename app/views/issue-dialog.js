// Panel on the right side that shows one issue next to the current view.
import { createIssueIdRenderer } from '../utils/issue-id-renderer.js';

/**
 * @typedef {{ getState: () => { selected_id: string|null } }} Store
 */

const WIDE_KEY = 'beads-ui.panel-wide';

/** A click on one of these does something itself, so it must not close. */
const INTERACTIVE =
  'a, button, input, select, textarea, label, summary, dialog, tr, li, [tabindex], [role="button"], .toast';

/**
 * Create and manage the issue panel.
 *
 * The panel is not modal: the view behind it stays visible and usable, so a
 * click on another issue switches the panel to that issue.
 *
 * @param {HTMLElement} mount_element - Container to attach the panel to (e.g., #detail-panel)
 * @param {Store} store - Read-only access to app state
 * @param {() => void} onClose - Called when the user closes the panel
 * @returns {{ open: (id: string) => void, close: () => void, getMount: () => HTMLElement }}
 */
export function createIssueDialog(mount_element, store, onClose) {
  const dialog = document.createElement('dialog');
  dialog.id = 'issue-dialog';
  dialog.setAttribute('aria-labelledby', 'issue-dialog-title');

  dialog.innerHTML = `
    <div class="issue-dialog__container" part="container">
      <header class="issue-dialog__header">
        <div class="issue-dialog__title">
          <span class="mono" id="issue-dialog-title"></span>
        </div>
        <button type="button" class="issue-dialog__wide" aria-label="Full width" title="Full width">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 1.5h4v4M12.5 1.5 8 6M5.5 12.5h-4v-4M1.5 12.5 6 8"/></svg>
        </button>
        <button type="button" class="issue-dialog__close" aria-label="Close" title="Close (Esc)">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m2.5 2.5 9 9M11.5 2.5l-9 9"/></svg>
        </button>
      </header>
      <div class="issue-dialog__body" id="issue-dialog-body" tabindex="-1"></div>
    </div>
  `;

  mount_element.appendChild(dialog);

  const body_mount = /** @type {HTMLElement} */ (
    dialog.querySelector('#issue-dialog-body')
  );
  const title_el = /** @type {HTMLElement} */ (
    dialog.querySelector('#issue-dialog-title')
  );
  const btn_close = /** @type {HTMLButtonElement} */ (
    dialog.querySelector('.issue-dialog__close')
  );
  const btn_wide = /** @type {HTMLButtonElement} */ (
    dialog.querySelector('.issue-dialog__wide')
  );

  /** @type {HTMLElement | null} */
  let last_focus = null;
  /** @type {string | null} */
  let open_id = null;

  /**
   * @param {boolean} is_wide
   */
  function setWide(is_wide) {
    dialog.classList.toggle('is-wide', is_wide);
    btn_wide.setAttribute('aria-pressed', String(is_wide));
  }

  function readWide() {
    try {
      return window.localStorage.getItem(WIDE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  btn_wide.addEventListener('click', () => {
    const is_wide = !dialog.classList.contains('is-wide');
    setWide(is_wide);
    try {
      window.localStorage.setItem(WIDE_KEY, String(is_wide));
    } catch {
      // Storage can be unavailable; the panel still resizes.
    }
  });
  btn_close.addEventListener('click', requestClose);

  // A non-modal dialog gets no `cancel` event, so Esc is handled here.
  document.addEventListener('keydown', (ev) => {
    if (
      ev.key === 'Escape' &&
      !ev.defaultPrevented &&
      dialog.open &&
      !document.querySelector('dialog[open]:not(#issue-dialog)')
    ) {
      ev.preventDefault();
      requestClose();
    }
  });

  document.addEventListener('click', (ev) => {
    const target = /** @type {Element} */ (ev.target);
    if (
      dialog.open &&
      target.isConnected &&
      !dialog.contains(target) &&
      !target.closest(INTERACTIVE)
    ) {
      requestClose();
    }
  });

  function requestClose() {
    close();
    onClose();
  }

  /**
   * @param {string} id
   */
  function open(id) {
    if (dialog.open && open_id === id) {
      return;
    }
    if (!dialog.open) {
      const active = document.activeElement;
      last_focus = active instanceof HTMLElement ? active : null;
      setWide(readWide());
    }
    open_id = id;
    title_el.replaceChildren(createIssueIdRenderer(id));
    dialog.setAttribute('open', '');
    body_mount.scrollTop = 0;
    // Focus the text, so the arrow keys and space scroll it right away.
    body_mount.focus({ preventScroll: true });
  }

  function close() {
    if (!dialog.open) {
      return;
    }
    dialog.removeAttribute('open');
    open_id = null;
    if (last_focus && document.contains(last_focus)) {
      last_focus.focus({ preventScroll: true });
    }
    last_focus = null;
  }

  return {
    open,
    close,
    getMount() {
      return body_mount;
    }
  };
}
