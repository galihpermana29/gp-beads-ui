import { html, nothing } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import {
  acceptFileDrag,
  getImageFiles,
  insertBlock,
  pickImages,
  replaceKeepingCursor,
  uploadImages
} from '../utils/image-upload.js';
import { debug } from '../utils/logging.js';
import { renderMarkdown } from '../utils/markdown.js';
import { showToast } from '../utils/toast.js';

/**
 * @typedef {{ field: string, title: string, class_name: string, spec_links?: boolean }} SectionSpec
 */

/**
 * An unsaved edit. `base` is the saved text at the moment editing started.
 *
 * @typedef {{ base: string, text: string, preview: boolean, saving: boolean, uploading: boolean }} Draft
 */

/**
 * Create the Markdown sections of the detail view: readable and selectable by
 * default, editable through an Edit button with Write and Preview tabs.
 *
 * Drafts are kept per issue and field. Switching to another issue, or a live
 * update of the current one, does not lose what was typed.
 *
 * @param {{
 *   root: HTMLElement,
 *   save: (issue_id: string, field: string, value: string) => Promise<void>,
 *   render: () => void
 * }} options
 */
export function createTextSections({ root, save, render }) {
  const log = debug('views:text-section');
  /** @type {Map<string, Draft>} */
  const drafts = new Map();

  /**
   * @param {string} issue_id
   * @param {string} field
   */
  function keyOf(issue_id, field) {
    return `${issue_id} ${field}`;
  }

  /**
   * @param {Draft} draft
   */
  function isChanged(draft) {
    return draft.text !== draft.base;
  }

  /**
   * @param {string} issue_id
   * @param {SectionSpec} spec
   * @param {string} text
   */
  function startEdit(issue_id, spec, text) {
    drafts.set(keyOf(issue_id, spec.field), {
      base: text,
      text,
      preview: false,
      saving: false,
      uploading: false
    });
    render();
    focusTextarea(spec);
  }

  /**
   * @param {SectionSpec} spec
   */
  function focusTextarea(spec) {
    /** @type {HTMLTextAreaElement | null} */
    const textarea = root.querySelector(`.${spec.class_name} textarea`);
    textarea?.focus({ preventScroll: true });
  }

  /**
   * Upload images and put them in the text at the cursor.
   *
   * @param {string} issue_id
   * @param {SectionSpec} spec
   * @param {Draft} draft
   * @param {File[]} files
   */
  function addImages(issue_id, spec, draft, files) {
    void uploadImages(files, issue_id, {
      key: draft,
      insert(text) {
        /** @type {HTMLTextAreaElement | null} */
        const textarea = root.querySelector(`.${spec.class_name} textarea`);
        const result = insertBlock(
          draft.text,
          textarea?.selectionStart ?? draft.text.length,
          text
        );
        draft.text = result.text;
        render();
        textarea?.setSelectionRange(result.cursor, result.cursor);
      },
      replace(from, to) {
        /** @type {HTMLTextAreaElement | null} */
        const textarea = root.querySelector(`.${spec.class_name} textarea`);
        const result = replaceKeepingCursor(
          draft.text,
          textarea?.selectionStart ?? 0,
          from,
          to
        );
        draft.text = result.text;
        render();
        // Setting the text moves the cursor to the end.
        textarea?.setSelectionRange(result.cursor, result.cursor);
      },
      onBusy(is_busy) {
        draft.uploading = is_busy;
        render();
      }
    });
  }

  /**
   * @param {string} key
   * @param {Draft} draft
   */
  function cancelEdit(key, draft) {
    if (isChanged(draft) && !window.confirm('Discard your changes?')) {
      return;
    }
    drafts.delete(key);
    render();
  }

  /**
   * @param {string} issue_id
   * @param {SectionSpec} spec
   * @param {Draft} draft
   * @param {string} saved_text - The text as it is saved right now.
   */
  async function saveEdit(issue_id, spec, draft, saved_text) {
    const key = keyOf(issue_id, spec.field);
    if (draft.saving || draft.uploading) {
      return;
    }
    if (!isChanged(draft)) {
      drafts.delete(key);
      render();
      return;
    }
    // An agent may have written to the same field in the meantime.
    if (
      saved_text !== draft.base &&
      !window.confirm(
        `${spec.title} was changed by someone else while you were editing. Overwrite their version?`
      )
    ) {
      return;
    }
    draft.saving = true;
    render();
    try {
      await save(issue_id, spec.field, draft.text);
      drafts.delete(key);
    } catch (err) {
      // Keep the draft, so nothing that was typed is lost.
      log('save %s failed for %s: %o', spec.field, issue_id, err);
      draft.saving = false;
      showToast(`Failed to save ${spec.title.toLowerCase()}`, 'error');
    }
    render();
  }

  /**
   * @param {string} issue_id
   * @param {SectionSpec} spec
   * @param {string} text
   */
  function readTemplate(issue_id, spec, text) {
    const name = spec.title.toLowerCase();
    const onEdit = () => startEdit(issue_id, spec, text);
    if (text.trim() === '') {
      return html`<section class="text-section is-empty ${spec.class_name}">
        <button type="button" class="text-section__add muted" @click=${onEdit}>
          Add ${name}
        </button>
      </section>`;
    }
    return html`<section class="text-section ${spec.class_name}">
      <header class="text-section__header">
        <h3 class="props-card__title">${spec.title}</h3>
        <button
          type="button"
          class="text-section__edit"
          aria-label=${`Edit ${name}`}
          @click=${onEdit}
        >
          Edit
        </button>
      </header>
      <div class="md">
        ${renderMarkdown(text, { breaks: true, spec_links: spec.spec_links })}
      </div>
    </section>`;
  }

  /**
   * @param {string} issue_id
   * @param {SectionSpec} spec
   * @param {string} text
   * @param {Draft} draft
   */
  function editTemplate(issue_id, spec, text, draft) {
    const key = keyOf(issue_id, spec.field);
    const onSave = () => saveEdit(issue_id, spec, draft, text);
    const onCancel = () => cancelEdit(key, draft);
    /**
     * @param {KeyboardEvent} ev
     */
    const onKeydown = (ev) => {
      if (ev.key === 'Escape') {
        // Do not let the panel close as well.
        ev.preventDefault();
        ev.stopPropagation();
        onCancel();
      } else if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) {
        ev.preventDefault();
        void onSave();
      }
    };
    /**
     * @param {ClipboardEvent | DragEvent} ev
     */
    const onFiles = (ev) => {
      const files = getImageFiles(
        'clipboardData' in ev ? ev.clipboardData : ev.dataTransfer
      );
      if (files) {
        ev.preventDefault();
        addImages(issue_id, spec, draft, files);
      }
    };
    /**
     * @param {boolean} preview
     */
    const showTab = (preview) => {
      draft.preview = preview;
      render();
      if (!preview) {
        focusTextarea(spec);
      }
    };
    return html`<section
      class="text-section is-editing ${spec.class_name}"
      @keydown=${onKeydown}
    >
      <header class="text-section__header">
        <h3 class="props-card__title">${spec.title}</h3>
        <div class="text-section__tabs" role="tablist">
          ${[false, true].map(
            (preview) =>
              html`<button
                type="button"
                role="tab"
                aria-selected=${draft.preview === preview ? 'true' : 'false'}
                @click=${() => showTab(preview)}
              >
                ${preview ? 'Preview' : 'Write'}
              </button>`
          )}
        </div>
      </header>
      ${draft.preview
        ? html`<div class="md text-section__preview">
            ${draft.text.trim()
              ? renderMarkdown(draft.text, { breaks: true })
              : html`<p class="muted">Nothing to preview</p>`}
          </div>`
        : html`<textarea
            aria-label=${spec.title}
            rows=${Math.max(6, draft.text.split('\n').length + 1)}
            .value=${live(draft.text)}
            ?disabled=${draft.saving}
            @paste=${onFiles}
            @dragover=${acceptFileDrag}
            @drop=${onFiles}
            @input=${(/** @type {Event} */ ev) => {
              draft.text = /** @type {HTMLTextAreaElement} */ (ev.target).value;
              render();
            }}
          ></textarea>`}
      <div class="editable-actions">
        <button
          type="button"
          class="btn primary"
          ?disabled=${draft.saving || draft.uploading}
          @click=${onSave}
        >
          ${draft.saving ? 'Saving…' : draft.uploading ? 'Uploading…' : 'Save'}
        </button>
        <button type="button" class="btn" @click=${onCancel}>Cancel</button>
        ${draft.preview
          ? nothing
          : html`<button
              type="button"
              class="btn"
              ?disabled=${draft.saving}
              @click=${() =>
                pickImages((files) => addImages(issue_id, spec, draft, files))}
            >
              Add image
            </button>`}
        <span class="text-section__hint muted"
          >${isChanged(draft) ? 'Unsaved changes' : nothing}</span
        >
      </div>
    </section>`;
  }

  return {
    /**
     * @param {string} issue_id
     * @param {SectionSpec} spec
     * @param {string} text
     */
    template(issue_id, spec, text) {
      const draft = drafts.get(keyOf(issue_id, spec.field));
      return draft
        ? editTemplate(issue_id, spec, text, draft)
        : readTemplate(issue_id, spec, text);
    },
    /** Close editors that were opened but never typed in. */
    dropUnchanged() {
      for (const [key, draft] of drafts) {
        if (!isChanged(draft)) {
          drafts.delete(key);
        }
      }
    },
    hasUnsaved() {
      return [...drafts.values()].some(isChanged);
    }
  };
}
