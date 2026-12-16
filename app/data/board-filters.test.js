import { describe, expect, test } from 'vitest';
import {
  EMPTY_BOARD_FILTERS,
  NONE,
  boardFilterOptions,
  matchesBoardFilters,
  normalizeBoardFilters
} from './board-filters.js';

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
 * @param {Partial<import('./board-filters.js').BoardFilters>} filters
 */
function idsFor(filters) {
  return ISSUES.filter((it) =>
    matchesBoardFilters(it, { ...EMPTY_BOARD_FILTERS, ...filters })
  ).map((it) => it.id);
}

describe('data/board-filters', () => {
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
    expect(idsFor({ repo: 'web', epic: 'E-1', agent: true })).toEqual([
      'E-1.1'
    ]);
  });

  test('collects options, finding parents by their children', () => {
    expect(boardFilterOptions(ISSUES)).toEqual({
      repos: ['api', 'web'],
      epics: [{ id: 'E-1', title: 'Cart' }]
    });
  });

  test('ignores broken stored values', () => {
    expect(normalizeBoardFilters(null)).toEqual(EMPTY_BOARD_FILTERS);
    expect(normalizeBoardFilters({ repo: 1, agent: 'yes' })).toEqual(
      EMPTY_BOARD_FILTERS
    );
  });
});
