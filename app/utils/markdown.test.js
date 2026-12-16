import { html, render } from 'lit-html';
import { describe, expect, test } from 'vitest';
import { joinWrappedLines, renderMarkdown } from './markdown.js';

describe('utils/markdown', () => {
  test('renders empty input', () => {
    const host = document.createElement('div');

    render(html`<div id="root">${renderMarkdown('')}</div>`, host);

    const root = /** @type {HTMLDivElement} */ (host.querySelector('#root'));
    expect(root.textContent).toBe('');
  });

  test('renders headings', () => {
    const host = document.createElement('div');

    render(html`<div>${renderMarkdown('# Title\n\n### Sub')}</div>`, host);

    const h1 = host.querySelector('h1');
    const h3 = host.querySelector('h3');
    expect(h1?.textContent).toBe('Title');
    expect(h3?.textContent).toBe('Sub');
  });

  test('renders paragraphs with and without blank lines', () => {
    const host = document.createElement('div');

    render(
      html`<div>
        ${renderMarkdown('First line\ncontinues\n\nSecond para')}
      </div>`,
      host
    );

    const ps = host.querySelectorAll('p');
    expect(ps.length).toBe(2);
    expect(ps[0].textContent).toBe('First line\ncontinues');
    expect(ps[1].textContent).toBe('Second para');
  });

  test('renders unordered list items', () => {
    const host = document.createElement('div');

    render(html`<div>${renderMarkdown('- a\n- b')}</div>`, host);

    const items = host.querySelectorAll('ul li');
    expect(items.length).toBe(2);
    expect(items[0].textContent).toBe('a');
    expect(items[1].textContent).toBe('b');
  });

  test('renders ordered list items', () => {
    const host = document.createElement('div');

    render(html`<div>${renderMarkdown('1. a\n2. b')}</div>`, host);

    const items = host.querySelectorAll('ol li');
    expect(items.length).toBe(2);
    expect(items[0].textContent).toBe('a');
    expect(items[1].textContent).toBe('b');
  });

  test('renders fenced code block', () => {
    const host = document.createElement('div');

    render(html`<div>${renderMarkdown('```\nline1\nline2\n```')}</div>`, host);

    const code = /** @type {HTMLElement} */ (host.querySelector('pre > code'));
    expect((code.textContent || '').trimEnd()).toBe('line1\nline2');
  });

  test('renders inline code', () => {
    const host = document.createElement('div');

    render(html`<div>${renderMarkdown('text `code` end')}</div>`, host);

    const code = /** @type {HTMLElement} */ (host.querySelector('p code'));
    expect(code.textContent).toBe('code');
  });

  test('renders http and mailto links', () => {
    const host = document.createElement('div');

    render(
      html`<div>
        ${renderMarkdown(
          '[web](https://example.com) and [mail](mailto:test@example.com)'
        )}
      </div>`,
      host
    );

    const hrefs = Array.from(host.querySelectorAll('a')).map((a) =>
      a.getAttribute('href')
    );
    expect(hrefs).toEqual(['https://example.com', 'mailto:test@example.com']);
  });

  test('sanitizes unsafe link schemes', () => {
    const host = document.createElement('div');

    render(
      html`<div>${renderMarkdown('x [danger](javascript:alert(1)) y')}</div>`,
      host
    );

    const hrefs = Array.from(host.querySelectorAll('a')).map(
      (a) => a.getAttribute('href') || ''
    );
    // DOMPurify removes/neutralizes javascript: links
    expect(hrefs.some((h) => h.startsWith('javascript:'))).toBe(false);
  });

  test('keeps typed line breaks when asked to', () => {
    const host = document.createElement('div');

    render(
      html`<div>${renderMarkdown('one\ntwo', { breaks: true })}</div>`,
      host
    );

    expect(host.querySelectorAll('br').length).toBe(1);
  });

  test('joins lines that an editor wrapped', () => {
    const wrapped = [
      'Shoppers lose their cart when they switch from phone to laptop. The cart only',
      'lives in the browser, so signing in on a second device shows an empty page and',
      'the shopper has to start over.',
      '',
      '- first item',
      '- second item'
    ].join('\n');

    expect(joinWrappedLines(wrapped)).toBe(
      [
        'Shoppers lose their cart when they switch from phone to laptop. The cart only lives in the browser, so signing in on a second device shows an empty page and the shopper has to start over.',
        '',
        '- first item',
        '- second item'
      ].join('\n')
    );
  });

  test('does not join short lines or code', () => {
    const notes =
      'Files: app/data/board-filters.js, app/views/board-filters.js, x\nRisk: low\nOwner: me';
    expect(joinWrappedLines(notes)).toBe(notes);

    const line = 'const some_long_name = another_long_name + yet_another_name;';
    const code = ['```', line, line, line, '```'].join('\n');
    expect(joinWrappedLines(code)).toBe(code);
  });
});
