import { describe, expect, test } from 'vitest';
import { linkSpecPaths, resolveSpecPath } from './spec-links.js';

/**
 * @param {string} html
 */
function specPathsIn(html) {
  const fragment = document.createRange().createContextualFragment(html);
  linkSpecPaths(fragment);
  return Array.from(fragment.querySelectorAll('[data-spec-path]')).map((el) =>
    el.getAttribute('data-spec-path')
  );
}

describe('utils/spec-links', () => {
  test('links paths in text and in inline code', () => {
    expect(
      specPathsIn(
        '<p>See docs/a.md and <code>web/.scratch/b-c/spec.md</code>.</p>'
      )
    ).toEqual(['docs/a.md', 'web/.scratch/b-c/spec.md']);
    expect(specPathsIn('<p>/Users/me/work/plan.md</p>')).toEqual([
      '/Users/me/work/plan.md'
    ]);
  });

  test('links Markdown links to files, but not to websites', () => {
    expect(
      specPathsIn(
        '<a href="../b.md#part">b</a> <a href="https://example.com/c.md">c</a>'
      )
    ).toEqual(['../b.md']);
    expect(specPathsIn('<p>https://example.com/docs/readme.md</p>')).toEqual(
      []
    );
  });

  test('leaves code blocks alone', () => {
    expect(specPathsIn('<pre><code>cat a.md</code></pre>')).toEqual([]);
  });

  test('resolves a link against the folder of the open spec', () => {
    expect(resolveSpecPath('docs/specs/a.md', '../b.md')).toBe('docs/b.md');
    expect(resolveSpecPath('docs/specs/a.md', 'my%20c.md')).toBe(
      'docs/specs/my c.md'
    );
  });
});
