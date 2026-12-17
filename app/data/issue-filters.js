/**
 * @import { IssueLite } from './list-selectors.js'
 */
import {
  AGENT_LABEL,
  isRepoLabel,
  labelsOf,
  reposOf
} from '../utils/issue-labels.js';

/**
 * Filter value for issues that have no repo, parent or label. It cannot clash
 * with a real value: labels and issue ids do not contain spaces.
 */
export const NONE = ' none';

/**
 * Filters that every view shares. An empty string means "no filter".
 *
 * @typedef {{ search: string, repo: string, epic: string, label: string, priority: string }} IssueFilters
 */

/** @type {Readonly<IssueFilters>} */
export const EMPTY_FILTERS = {
  search: '',
  repo: '',
  epic: '',
  label: '',
  priority: ''
};

const FILTER_KEYS = /** @type {Array<keyof IssueFilters>} */ (
  Object.keys(EMPTY_FILTERS)
);

/**
 * Read filters from an untrusted value, such as parsed localStorage content.
 *
 * @param {any} value
 * @returns {IssueFilters}
 */
export function normalizeFilters(value) {
  const filters = { ...EMPTY_FILTERS };
  for (const key of FILTER_KEYS) {
    if (typeof value?.[key] === 'string') {
      filters[key] = value[key];
    }
  }
  if (!/^[0-4]?$/.test(filters.priority)) {
    filters.priority = '';
  }
  // Saved by a version that had a separate switch for this label.
  if (value?.agent === true && filters.label === '') {
    filters.label = AGENT_LABEL;
  }
  return filters;
}

/**
 * @param {IssueFilters} filters
 */
export function hasFilters(filters) {
  return FILTER_KEYS.some((key) => filters[key] !== '');
}

/**
 * @param {IssueFilters} a
 * @param {IssueFilters} b
 */
export function sameFilters(a, b) {
  return FILTER_KEYS.every((key) => a[key] === b[key]);
}

/**
 * Filters in the query of a link, or null when the link has none.
 *
 * @param {URLSearchParams} params
 * @returns {IssueFilters | null}
 */
export function filtersFromParams(params) {
  if (!FILTER_KEYS.some((key) => params.has(key))) {
    return null;
  }
  return normalizeFilters(Object.fromEntries(params));
}

/**
 * @param {IssueFilters} filters
 * @param {URLSearchParams} params - Receives the active filters.
 */
export function addFiltersToParams(filters, params) {
  for (const key of FILTER_KEYS) {
    if (filters[key] !== '') {
      params.set(key, filters[key]);
    }
  }
}

/**
 * @param {IssueLite} issue
 * @param {IssueFilters} filters
 */
export function matchesFilters(issue, filters) {
  return (
    matchesSearch(issue, filters.search) &&
    matchesValue(reposOf(issue), filters.repo) &&
    matchesEpic(issue, filters.epic) &&
    matchesValue(workflowLabelsOf(issue), filters.label) &&
    (filters.priority === '' ||
      String(issue.priority ?? 2) === filters.priority)
  );
}

/**
 * @param {IssueLite} issue
 * @param {string} search
 */
function matchesSearch(issue, search) {
  const needle = search.trim().toLowerCase();
  if (needle === '') {
    return true;
  }
  return [issue.id, issue.title, issue.description, issue.notes].some((text) =>
    (text ?? '').toLowerCase().includes(needle)
  );
}

/**
 * @param {string[]} values
 * @param {string} wanted
 */
function matchesValue(values, wanted) {
  if (wanted === NONE) {
    return values.length === 0;
  }
  return wanted === '' || values.includes(wanted);
}

/**
 * @param {IssueLite} issue
 * @param {string} epic
 */
function matchesEpic(issue, epic) {
  if (epic === NONE) {
    return !issue.parent;
  }
  // Match the parent itself too, so a view shows the whole epic.
  return epic === '' || issue.parent === epic || issue.id === epic;
}

/**
 * Labels without the repositories, which have their own filter.
 *
 * @param {IssueLite} issue
 */
function workflowLabelsOf(issue) {
  return labelsOf(issue).filter((label) => !isRepoLabel(label));
}

/**
 * @typedef {{ repos: string[], labels: string[], epics: Array<{ id: string, title: string }> }} FilterOptions
 */

/**
 * Collect the repos, labels and parents that occur in the given issues.
 *
 * Parents are found through their children, not by type: most parents are not
 * of type `epic`.
 *
 * @param {IssueLite[]} issues
 * @returns {FilterOptions}
 */
export function filterOptions(issues) {
  const titles = new Map(issues.map((it) => [it.id, it.title || it.id]));
  const repos = new Set(issues.flatMap((it) => reposOf(it)));
  const labels = new Set(issues.flatMap((it) => workflowLabelsOf(it)));
  const parents = new Set(issues.flatMap((it) => (it.parent ? it.parent : [])));
  return {
    repos: [...repos].sort((a, b) => a.localeCompare(b)),
    labels: [...labels].sort((a, b) => a.localeCompare(b)),
    epics: [...parents]
      .map((id) => ({ id, title: titles.get(id) || id }))
      .sort((a, b) => a.title.localeCompare(b.title))
  };
}
