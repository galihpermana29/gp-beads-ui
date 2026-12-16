/**
 * @import { IssueLite } from './list-selectors.js'
 */
import { isReadyForAgent, reposOf } from '../utils/issue-labels.js';

/**
 * Filter value for issues that have no repo or no parent. It cannot clash with
 * a real value: labels and issue ids do not contain spaces.
 */
export const NONE = ' none';

/**
 * @typedef {{ repo: string, epic: string, agent: boolean }} BoardFilters
 */

/** @type {Readonly<BoardFilters>} */
export const EMPTY_BOARD_FILTERS = { repo: '', epic: '', agent: false };

/**
 * Read filters from an untrusted value, such as parsed localStorage content.
 *
 * @param {any} value
 * @returns {BoardFilters}
 */
export function normalizeBoardFilters(value) {
  return {
    repo: typeof value?.repo === 'string' ? value.repo : '',
    epic: typeof value?.epic === 'string' ? value.epic : '',
    agent: value?.agent === true
  };
}

/**
 * @param {BoardFilters} filters
 */
export function hasBoardFilters(filters) {
  return filters.repo !== '' || filters.epic !== '' || filters.agent;
}

/**
 * @param {IssueLite} issue
 * @param {BoardFilters} filters
 */
export function matchesBoardFilters(issue, filters) {
  return (
    matchesRepo(issue, filters.repo) &&
    matchesEpic(issue, filters.epic) &&
    (!filters.agent || isReadyForAgent(issue))
  );
}

/**
 * @param {IssueLite} issue
 * @param {string} repo
 */
function matchesRepo(issue, repo) {
  const repos = reposOf(issue);
  if (repo === NONE) {
    return repos.length === 0;
  }
  return repo === '' || repos.includes(repo);
}

/**
 * @param {IssueLite} issue
 * @param {string} epic
 */
function matchesEpic(issue, epic) {
  if (epic === NONE) {
    return !issue.parent;
  }
  // Match the parent itself too, so the board shows the whole epic.
  return epic === '' || issue.parent === epic || issue.id === epic;
}

/**
 * Collect the repos and parents that occur in the given issues.
 *
 * Parents are found through their children, not by type: most parents are not
 * of type `epic`.
 *
 * @param {IssueLite[]} issues
 * @returns {{ repos: string[], epics: Array<{ id: string, title: string }> }}
 */
export function boardFilterOptions(issues) {
  const titles = new Map(issues.map((it) => [it.id, it.title || it.id]));
  const repos = new Set(issues.flatMap((it) => reposOf(it)));
  const parents = new Set(issues.flatMap((it) => (it.parent ? it.parent : [])));
  return {
    repos: [...repos].sort((a, b) => a.localeCompare(b)),
    epics: [...parents]
      .map((id) => ({ id, title: titles.get(id) || id }))
      .sort((a, b) => a.title.localeCompare(b.title))
  };
}
