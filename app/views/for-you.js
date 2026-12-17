/**
 * @import { IssueLite } from '../data/list-selectors.js'
 */
import { html, nothing, render } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';
import {
  filterOptions,
  hasFilters,
  matchesFilters,
  normalizeFilters,
  sameFilters
} from '../data/issue-filters.js';
import { createListSelectors } from '../data/list-selectors.js';
import { cmpClosedDesc, cmpPriorityThenCreated } from '../data/sort.js';
import {
  FOLLOW_UP_LABEL,
  HUMAN_LABEL,
  TRIAGE_LABEL,
  hasLabel,
  reposOf
} from '../utils/issue-labels.js';
import { debug } from '../utils/logging.js';
import { priorityIcon } from '../utils/priority-icon.js';
import { showToast } from '../utils/toast.js';
import { filterBarTemplate } from './filter-bar.js';

const OPEN_LIST = 'tab:for-you:open';
const CLOSED_LIST = 'tab:for-you:closed';

/**
 * @typedef {{ id: string, title: string, hint: string, issues: IssueLite[], can_finish?: boolean }} Section
 */

/**
 * Everything that waits for a person, in one list. Each issue is there once.
 *
 * @param {HTMLElement} mount_element
 * @param {NonNullable<Parameters<typeof createListSelectors>[0]>} issue_stores
 * @param {{ getState: () => any, setState: (patch: any) => void, subscribe: (fn: (s: any) => void) => () => void }} store
 * @param {(id: string) => void} gotoIssue
 * @param {(type: 'label-remove', payload: unknown) => Promise<unknown>} send - Throws when a change fails.
 * @returns {{ load: () => void }}
 */
export function createForYouView(
  mount_element,
  issue_stores,
  store,
  gotoIssue,
  send
) {
  const log = debug('views:for-you');
  const selectors = createListSelectors(issue_stores);
  let filters = normalizeFilters(store.getState().filters);
  /**
   * Issues whose follow-up is being marked as done.
   *
   * @type {Set<string>}
   */
  const finishing = new Set();

  /**
   * @param {IssueLite[]} open
   * @param {IssueLite[]} closed
   * @returns {Section[]}
   */
  function sectionsOf(open, closed) {
    // A deferred issue can wait, whatever its label says.
    const current = open.filter((it) => it.status !== 'deferred');
    const decide = current.filter((it) => hasLabel(it, HUMAN_LABEL));
    const triage = current.filter(
      (it) => hasLabel(it, TRIAGE_LABEL) && !hasLabel(it, HUMAN_LABEL)
    );
    const follow_up = closed.filter((it) => hasLabel(it, FOLLOW_UP_LABEL));
    return [
      {
        id: 'decide',
        title: 'Waiting for you',
        hint: 'Needs a decision, a review or access that an agent does not have.',
        issues: decide.sort(cmpPriorityThenCreated)
      },
      {
        id: 'follow-up',
        title: 'Closed, with something left',
        hint: 'The notes say what is left to do or check.',
        issues: follow_up.sort(cmpClosedDesc),
        can_finish: true
      },
      {
        id: 'triage',
        title: 'To triage',
        hint: 'Decide whether an agent can do it, you have to, or it can wait.',
        issues: triage.sort(cmpPriorityThenCreated)
      }
    ];
  }

  function template() {
    const open = selectors.selectIssuesFor(OPEN_LIST);
    const closed = selectors.selectIssuesFor(CLOSED_LIST);
    const all = [...open, ...closed];
    const titles = new Map(all.map((it) => [it.id, it.title || it.id]));
    const sections = sectionsOf(
      open.filter((it) => matchesFilters(it, filters)),
      closed.filter((it) => matchesFilters(it, filters))
    ).filter(({ issues }) => issues.length > 0);
    return html`
      <div class="panel__header">
        ${filterBarTemplate(filters, filterOptions(all), onFiltersChange)}
      </div>
      <div class="panel__body for-you__body">
        ${sections.length === 0
          ? html`<p class="for-you__empty">
              ${hasFilters(filters)
                ? 'Nothing that waits for you matches these filters.'
                : 'Nothing is waiting for you.'}
            </p>`
          : sections.map((section) => sectionTemplate(section, titles))}
      </div>
    `;
  }

  /**
   * @param {Section} section
   * @param {Map<string, string>} titles
   */
  function sectionTemplate({ id, title, hint, issues, can_finish }, titles) {
    return html`
      <section class="for-you__section" aria-labelledby=${`for-you-${id}`}>
        <h2 id=${`for-you-${id}`}>
          ${title} <span class="for-you__count">${issues.length}</span>
        </h2>
        <p class="for-you__hint">${hint}</p>
        <ul>
          ${repeat(
            issues,
            (it) => it.id,
            (it) => itemTemplate(it, titles, can_finish === true)
          )}
        </ul>
      </section>
    `;
  }

  /**
   * @param {IssueLite} issue
   * @param {Map<string, string>} titles
   * @param {boolean} can_finish
   */
  function itemTemplate(issue, titles, can_finish) {
    const details = [
      issue.id,
      reposOf(issue).join(', '),
      issue.parent ? titles.get(issue.parent) || issue.parent : ''
    ].filter((text) => text !== '');
    return html`
      <li class="for-you__item" data-issue-id=${issue.id}>
        <button
          type="button"
          class="for-you__open"
          @click=${() => gotoIssue(issue.id)}
        >
          <span class="for-you__title">${issue.title || '(no title)'}</span>
          <span class="for-you__meta">
            ${priorityIcon(issue.priority)} ${details.join(' / ')}
          </span>
        </button>
        ${can_finish
          ? html`<button
              type="button"
              class="for-you__done"
              ?disabled=${finishing.has(issue.id)}
              title=${`Remove the label ${FOLLOW_UP_LABEL}`}
              @click=${() => finish(issue.id)}
            >
              Done
            </button>`
          : nothing}
      </li>
    `;
  }

  /**
   * @param {Partial<typeof filters>} patch
   */
  function onFiltersChange(patch) {
    filters = { ...filters, ...patch };
    store.setState({ filters });
    doRender();
  }

  /**
   * @param {string} id
   */
  async function finish(id) {
    finishing.add(id);
    doRender();
    try {
      await send('label-remove', { id, label: FOLLOW_UP_LABEL });
      showToast(`Nothing left on ${id}`, 'success', 1500);
    } catch (err) {
      log('finish %s failed: %o', id, err);
      showToast(`Could not update ${id}`, 'error');
    }
    finishing.delete(id);
    doRender();
  }

  function doRender() {
    render(template(), mount_element);
  }

  selectors.subscribe(doRender, [OPEN_LIST, CLOSED_LIST]);
  store.subscribe((state) => {
    const next = normalizeFilters(state.filters);
    if (!sameFilters(next, filters)) {
      filters = next;
      if (state.view === 'for-you') {
        doRender();
      }
    }
  });

  return { load: doRender };
}
