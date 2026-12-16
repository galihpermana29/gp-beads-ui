import { html, svg } from 'lit-html';
import { priority_levels } from './priority.js';

const BAR_HEIGHTS = [4, 7, 10];

/**
 * Monochrome priority icon: a filled square for critical, one to three bars for
 * low to high, and dots for backlog.
 *
 * @param {number | null | undefined} priority
 */
export function priorityIcon(priority) {
  const level = Math.max(
    0,
    Math.min(4, typeof priority === 'number' ? priority : 2)
  );
  const label = `Priority: ${priority_levels[level]}`;
  return html`<svg
    class="priority-icon"
    viewBox="0 0 14 14"
    width="14"
    height="14"
    role="img"
    aria-label=${label}
  >
    <title>${label}</title>
    ${level === 0 ? critical() : level === 4 ? backlog() : bars(4 - level)}
  </svg>`;
}

function critical() {
  return svg`
    <rect x="1" y="1" width="12" height="12" rx="3" fill="currentColor" />
    <rect x="6.25" y="3.5" width="1.5" height="4.5" rx="0.75" fill="var(--bg)" />
    <circle cx="7" cy="10" r="0.9" fill="var(--bg)" />
  `;
}

function backlog() {
  return [2, 6, 10].map(
    (x) =>
      svg`<rect x=${x} y="6" width="2" height="2" rx="0.5" fill="currentColor" />`
  );
}

/**
 * @param {number} filled
 */
function bars(filled) {
  return BAR_HEIGHTS.map(
    (height, index) =>
      svg`<rect
        x=${1.5 + index * 4}
        y=${12 - height}
        width="3"
        height=${height}
        rx="1"
        fill="currentColor"
        opacity=${index < filled ? 1 : 0.28}
      />`
  );
}
