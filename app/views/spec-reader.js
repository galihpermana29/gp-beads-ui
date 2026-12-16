import { html } from 'lit-html';
import { renderMarkdown } from '../utils/markdown.js';
import { resolveSpecPath } from '../utils/spec-links.js';

/**
 * @typedef {{ path: string, content: string | null, error: string | null }} OpenSpec
 */

/**
 * Create the reader that shows a spec in place of the issue that links to it.
 *
 * @param {{
 *   root: HTMLElement,
 *   read: (spec_path: string) => Promise<unknown>,
 *   render: () => void
 * }} options - `root` is the element that scrolls and receives the clicks.
 */
export function createSpecReader({ root, read, render }) {
  /** Opened specs, the visible one last. @type {OpenSpec[]} */
  let history = [];
  /** Scroll position of what each spec replaced. @type {number[]} */
  let scroll_positions = [];

  function current() {
    return history[history.length - 1];
  }

  /**
   * @param {string} spec_path
   */
  async function open(spec_path) {
    /** @type {OpenSpec} */
    const spec = { path: spec_path, content: null, error: null };
    history.push(spec);
    scroll_positions.push(root.scrollTop);
    render();
    root.scrollTop = 0;
    root.focus({ preventScroll: true });
    try {
      const result = /** @type {{ path: string, content: string }} */ (
        await read(spec_path)
      );
      spec.path = result.path;
      spec.content = result.content;
    } catch (err) {
      const { code, message } = /** @type {any} */ (err || {});
      spec.error =
        code === 'not_found'
          ? 'This file was not found in the workspace.'
          : message || 'This file could not be read.';
    }
    if (current() === spec) {
      render();
    }
  }

  function back() {
    history.pop();
    const scroll_top = scroll_positions.pop() || 0;
    render();
    root.scrollTop = scroll_top;
    root.focus({ preventScroll: true });
  }

  /**
   * @param {MouseEvent} ev
   */
  function onClick(ev) {
    const link = /** @type {Element} */ (ev.target).closest('.md a[href]');
    if (!link) {
      return;
    }
    const spec_path = link.getAttribute('data-spec-path');
    if (spec_path) {
      ev.preventDefault();
      // A link in a spec is relative to that spec. A path in its text is
      // written like in an issue: relative to the workspace or the repo.
      const is_link = link.getAttribute('href') !== '#';
      const from = current();
      void open(
        from && is_link ? resolveSpecPath(from.path, spec_path) : spec_path
      );
    } else if (
      !/^(?:https?:|mailto:|#\/)/i.test(link.getAttribute('href') || '')
    ) {
      // A relative link would leave the app, and `#...` would change the route.
      ev.preventDefault();
    }
  }

  /**
   * @param {KeyboardEvent} ev
   */
  function onKeydown(ev) {
    if (ev.key === 'Escape' && history.length > 0) {
      // Go back to the issue instead of closing the panel.
      ev.preventDefault();
      back();
    }
  }

  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKeydown);

  return {
    isOpen() {
      return history.length > 0;
    },
    /** Forget the open spec, without a render. */
    reset() {
      history = [];
      scroll_positions = [];
    },
    /**
     * @param {string} issue_id
     */
    template(issue_id) {
      const spec = current();
      const previous = history[history.length - 2];
      return html`<div class="panel__body spec-reader" id="detail-root">
        <div class="spec-reader__bar">
          <button type="button" class="spec-reader__back" @click=${back}>
            Back to ${previous ? previous.path : issue_id}
          </button>
        </div>
        <p class="spec-reader__path mono">${spec.path}</p>
        ${spec.error
          ? html`<p class="spec-reader__error" role="alert">${spec.error}</p>`
          : spec.content === null
            ? html`<p class="muted">Loading…</p>`
            : html`<article class="md">
                ${renderMarkdown(withoutFrontMatter(spec.content), {
                  spec_links: true
                })}
              </article>`}
      </div>`;
    },
    destroy() {
      root.removeEventListener('click', onClick);
      root.removeEventListener('keydown', onKeydown);
    }
  };
}

/**
 * @param {string} markdown
 * @returns {string}
 */
function withoutFrontMatter(markdown) {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
}
