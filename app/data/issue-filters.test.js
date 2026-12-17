import { describe, expect, test } from 'vitest';
import {
  EMPTY_FILTERS,
  NONE,
  filterOptions,
  matchesFilters,
  normalizeFilters
} from './issue-filters.js';

const ISSUES = [
  { id: 'E-1', title: 'Cart', labels: ['repo:web'] },
  {
    id: 'E-1.1',
    title: 'Endpoint',
    parent: 'E-1',
    labels: ['repo:api', 'repo:web', 'ready-for-agent']
  },
  { id: 'E-1.2', title: 'Page', parent: 'E-1', labels: ['repo:web'] },
  { id: 'X-1', title: 'Loose end' }
];

/**
 * @param {Partial<import('./issue-filters.js').IssueFilters>} filters
 */
function idsFor(filters) {
  return ISSUES.filter((it) =>
    matchesFilters(it, { ...EMPTY_FILTERS, ...filters })
  ).map((it) => it.id);
}

describe('data/issue-filters', () => {
  test('shows everything without filters', () => {
    expect(idsFor({})).toEqual(['E-1', 'E-1.1', 'E-1.2', 'X-1']);
  });

  test('matches an issue on each of its repos', () => {
    expect(idsFor({ repo: 'api' })).toEqual(['E-1.1']);
    expect(idsFor({ repo: 'web' })).toEqual(['E-1', 'E-1.1', 'E-1.2']);
    expect(idsFor({ repo: NONE })).toEqual(['X-1']);
  });

  test('matches an epic together with its children', () => {
    expect(idsFor({ epic: 'E-1' })).toEqual(['E-1', 'E-1.1', 'E-1.2']);
    expect(idsFor({ epic: NONE })).toEqual(['E-1', 'X-1']);
  });

  test('combines filters', () => {
    expect(
      idsFor({ repo: 'web', epic: 'E-1', label: 'ready-for-agent' })
    ).toEqual(['E-1.1']);
  });

  test('collects options, finding parents by their children', () => {
    expect(filterOptions(ISSUES)).toEqual({
      repos: ['api', 'web'],
      labels: ['ready-for-agent'],
      epics: [{ id: 'E-1', title: 'Cart' }]
    });
  });

  test('ignores broken stored values', () => {
    expect(normalizeFilters(null)).toEqual(EMPTY_FILTERS);
    expect(normalizeFilters({ repo: 1, agent: 'yes' })).toEqual(EMPTY_FILTERS);
  });
});
