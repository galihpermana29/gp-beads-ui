/**
 * @import { ViewName } from '../state.js'
 * @import { IssueFilters } from '../data/issue-filters.js'
 */
import { EMPTY_FILTERS, addFiltersToParams } from '../data/issue-filters.js';

/** @type {readonly ViewName[]} */
export const VIEW_NAMES = ['for-you', 'issues', 'epics', 'board'];

/**
 * Build a canonical issue hash that retains the view.
 *
 * @param {ViewName} view
 * @param {string} id
 * @param {IssueFilters} [filters]
 */
export function issueHashFor(view, id, filters = EMPTY_FILTERS) {
  return viewHashFor(VIEW_NAMES.includes(view) ? view : 'issues', id, filters);
}

/**
 * Build the hash for what is on screen, so a link shows the same thing.
 *
 * @param {ViewName} view
 * @param {string | null} id - Open issue, if any.
 * @param {IssueFilters} [filters]
 */
export function viewHashFor(view, id, filters = EMPTY_FILTERS) {
  const params = new URLSearchParams();
  if (id) {
    params.set('issue', id);
  }
  addFiltersToParams(filters, params);
  const query = params.toString();
  return `#/${view}${query ? `?${query}` : ''}`;
}
