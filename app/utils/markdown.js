import DOMPurify from 'dompurify';
import { unsafeHTML } from 'lit-html/directives/unsafe-html.js';
import { Marked } from 'marked';
import { linkSpecPaths } from './spec-links.js';

/** Lines of text that an editor wrapped are within this range. */
const MIN_WRAP_WIDTH = 60;
const MAX_WRAP_WIDTH = 120;

/** A line that starts a new Markdown block, so it never continues the last. */
const BLOCK_START =
  /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|>|\||```|~~~|<|[-=*_]{3,}\s*$)/;
const FENCE = /^\s*(?:```|~~~)/;

const standard = new Marked();
const with_breaks = new Marked({ breaks: true });

/**
 * Render Markdown safely as HTML using marked and DOMPurify.
 * Returns a lit-html TemplateResult via the unsafeHTML directive so it can be
 * embedded directly in templates.
 *
 * Set `breaks` for text that people type into an issue, where a new line means
 * a new line. Leave it out for Markdown files. Set `spec_links` to make paths to
 * Markdown files clickable.
 *
 * @param {string} markdown - Markdown source text
 * @param {{ breaks?: boolean, spec_links?: boolean }} [options]
 */
export function renderMarkdown(markdown, options = {}) {
  const parsed = /** @type {string} */ (
    options.breaks
      ? with_breaks.parse(joinWrappedLines(markdown))
      : standard.parse(markdown)
  );
  if (!options.spec_links) {
    return unsafeHTML(DOMPurify.sanitize(parsed));
  }
  const fragment = DOMPurify.sanitize(parsed, { RETURN_DOM_FRAGMENT: true });
  linkSpecPaths(fragment);
  const host = document.createElement('div');
  host.append(fragment);
  return unsafeHTML(host.innerHTML);
}

/**
 * Join lines that an editor wrapped at a fixed width, so that they do not
 * become hard line breaks.
 *
 * A wrapped line is one where the first word of the next line would not have
 * fit. One such line can be a coincidence, so nothing is joined unless it
 * happens at least twice in the text.
 *
 * @param {string} markdown
 * @returns {string}
 */
export function joinWrappedLines(markdown) {
  const lines = markdown.split('\n');
  const is_code = codeLines(lines);
  const width = Math.max(
    ...lines.map((line, index) => (is_code[index] ? 0 : line.length))
  );
  if (width < MIN_WRAP_WIDTH || width > MAX_WRAP_WIDTH) {
    return markdown;
  }
  const is_wrapped = lines.map((line, index) => {
    const previous = lines[index - 1];
    if (
      !previous?.trim() ||
      !line.trim() ||
      is_code[index] ||
      is_code[index - 1] ||
      BLOCK_START.test(line) ||
      /^\s*(?:#|\|)/.test(previous)
    ) {
      return false;
    }
    const first_word = line.trim().split(/\s/, 1)[0];
    return previous.length + 1 + first_word.length > width;
  });
  if (is_wrapped.filter(Boolean).length < 2) {
    return markdown;
  }
  return lines.reduce((joined, line, index) =>
    is_wrapped[index] ? `${joined} ${line.trimStart()}` : `${joined}\n${line}`
  );
}

/**
 * Mark the lines that belong to a fenced code block, fences included.
 *
 * @param {string[]} lines
 * @returns {boolean[]}
 */
function codeLines(lines) {
  let in_code = false;
  return lines.map((line) => {
    if (FENCE.test(line)) {
      in_code = !in_code;
      return true;
    }
    return in_code;
  });
}
