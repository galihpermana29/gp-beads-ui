/**
 * @import { IssueLite } from '../data/list-selectors.js'
 */
import { html, nothing } from 'lit-html';
import { createIssueIdRenderer } from '../utils/issue-id-renderer.js';
import { AGENT_LABEL, hasLabel, reposOf } from '../utils/issue-labels.js';
import { typeLabel } from '../utils/issue-type.js';
import { priorityIcon } from '../utils/priority-icon.js';

/**
 * Content of a board card. The surrounding element, with its click and drag
 * handlers, belongs to the board.
 *
 * @param {IssueLite} issue
 * @param {{ epic_title: string }} context
 */
export function boardCardContent(issue, context) {
  const type = issue.issue_type || 'task';
  const repos = reposOf(issue).join(', ');
  // A closed issue can keep the label, but no agent will pick it up.
  const is_for_agent = hasLabel(issue, AGENT_LABEL) && !issue.closed_at;
  return html`
    <div class="board-card__top">
      ${createIssueIdRenderer(issue.id, { class_name: 'board-card__id' })}
      ${type === 'task'
        ? nothing
        : html`<span class="board-card__type"
            >${typeLabel(type) || type}</span
          >`}
      ${is_for_agent
        ? html`<span class="agent-mark" title="Label: ready-for-agent"
            >Agent</span
          >`
        : nothing}
    </div>
    <div class="board-card__title" title=${issue.title || ''}>
      ${issue.title || '(no title)'}
    </div>
    <div class="board-card__meta">
      ${priorityIcon(issue.priority)}
      ${repos
        ? html`<span class="board-card__repo" title=${repos}>${repos}</span>`
        : nothing}
      ${context.epic_title
        ? html`<span class="board-card__epic" title=${context.epic_title}
            >${context.epic_title}</span
          >`
        : nothing}
    </div>
  `;
}
