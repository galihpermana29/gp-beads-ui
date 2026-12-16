/** A relative or absolute path to a Markdown file. */
const SPEC_PATH = /(?:[\w.@~-]*\/)*[\w.@-]+\.md\b/g;

/**
 * Turn paths to Markdown files in rendered text into links that carry the path
 * in `data-spec-path`.
 *
 * @param {DocumentFragment} fragment
 */
export function linkSpecPaths(fragment) {
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  /** @type {Text[]} */
  const text_nodes = [];
  while (walker.nextNode()) {
    text_nodes.push(/** @type {Text} */ (walker.currentNode));
  }
  for (const node of text_nodes) {
    const parent = node.parentElement;
    if (!parent?.closest('a, pre')) {
      linkTextNode(node);
    }
  }
  for (const link of Array.from(fragment.querySelectorAll('a[href]'))) {
    const href = link.getAttribute('href') || '';
    if (isSpecHref(href)) {
      link.setAttribute('data-spec-path', decodeURI(href.split('#')[0]));
    }
  }
}

/**
 * Whether a link points to a Markdown file in the workspace, not to a website.
 *
 * @param {string} href
 * @returns {boolean}
 */
function isSpecHref(href) {
  return (
    /\.md(?:#.*)?$/i.test(href) && !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href)
  );
}

/**
 * @param {Text} node
 */
function linkTextNode(node) {
  const text = node.data;
  /** @type {Array<string | HTMLElement>} */
  const parts = [];
  let end = 0;
  for (const match of text.matchAll(SPEC_PATH)) {
    // Part of a URL, such as https://example.com/readme.md
    if (/[:/]$/.test(text.slice(0, match.index))) {
      continue;
    }
    const link = document.createElement('a');
    link.href = '#';
    link.textContent = match[0];
    link.setAttribute('data-spec-path', match[0]);
    parts.push(text.slice(end, match.index), link);
    end = match.index + match[0].length;
  }
  if (parts.length > 0) {
    node.replaceWith(...parts, text.slice(end));
  }
}

/**
 * Resolve a link inside a spec against the folder of that spec.
 *
 * @param {string} from_path - Path of the open spec, relative to the workspace.
 * @param {string} href
 * @returns {string}
 */
export function resolveSpecPath(from_path, href) {
  const base = new URL(from_path, 'file:///');
  return decodeURI(new URL(href, base).pathname).slice(1);
}
