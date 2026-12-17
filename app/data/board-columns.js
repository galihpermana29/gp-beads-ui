/**
 * @import { SettableStatus } from '../protocol.js'
 */
import {
  AGENT_LABEL,
  HUMAN_LABEL,
  TRIAGE_LABEL,
  hasLabel
} from '../utils/issue-labels.js';

/**
 * A column is not the same as a status: an issue in Ready and one in Blocked
 * can both be `open`.
 *
 * - `status`: what an issue gets when it is dropped here or created here.
 * - `label`: the workflow label that puts an open issue in this column.
 * - `can_create`: whether the column offers a button for a new issue.
 *
 * @typedef {{ id: string, title: string, status: SettableStatus, label?: string, can_create: boolean }} BoardColumn
 */

/** @type {readonly BoardColumn[]} */
export const BOARD_COLUMNS = [
  {
    id: 'triage-col',
    title: 'Triage',
    status: 'open',
    label: TRIAGE_LABEL,
    can_create: true
  },
  {
    id: 'human-col',
    title: 'For you',
    status: 'open',
    label: HUMAN_LABEL,
    can_create: true
  },
  {
    id: 'agent-col',
    title: 'For agent',
    status: 'open',
    label: AGENT_LABEL,
    can_create: true
  },
  { id: 'ready-col', title: 'Ready', status: 'open', can_create: true },
  // Setting `open` would only land here when another issue blocks this one.
  { id: 'blocked-col', title: 'Blocked', status: 'blocked', can_create: false },
  {
    id: 'in-progress-col',
    title: 'In progress',
    status: 'in_progress',
    can_create: true
  },
  { id: 'closed-col', title: 'Closed', status: 'closed', can_create: false },
  {
    id: 'deferred-col',
    title: 'Deferred',
    status: 'deferred',
    can_create: true
  }
];

const WORKFLOW_LABELS = [TRIAGE_LABEL, HUMAN_LABEL, AGENT_LABEL];

/**
 * Which columns the board shows, and in which order.
 *
 * @typedef {{ id: string, is_visible: boolean }} ColumnSetting
 */

/** @type {readonly ColumnSetting[]} */
export const DEFAULT_COLUMN_SETTINGS = BOARD_COLUMNS.map(({ id }) => ({
  id,
  is_visible: id !== 'deferred-col'
}));

/**
 * Read settings from an untrusted value. Columns it does not know about, such
 * as those added by a newer version, come last with their default visibility.
 *
 * @param {unknown} value
 * @returns {ColumnSetting[]}
 */
export function normalizeColumnSettings(value) {
  /** @type {ColumnSetting[]} */
  const settings = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const is_known = BOARD_COLUMNS.some(({ id }) => id === entry?.id);
    const is_new = !settings.some(({ id }) => id === entry?.id);
    if (is_known && is_new) {
      settings.push({ id: entry.id, is_visible: entry.is_visible === true });
    }
  }
  for (const entry of DEFAULT_COLUMN_SETTINGS) {
    if (!settings.some(({ id }) => id === entry.id)) {
      settings.push({ ...entry });
    }
  }
  return settings;
}

/**
 * @param {string} id
 * @returns {BoardColumn | undefined}
 */
export function findColumn(id) {
  return BOARD_COLUMNS.find((column) => column.id === id);
}

/**
 * Column for an open issue that nothing blocks. An issue with several workflow
 * labels goes to the first one: triage comes before any decision.
 *
 * @param {{ labels?: unknown }} issue
 */
export function readyColumnOf(issue) {
  const column = BOARD_COLUMNS.find(
    ({ label }) => label !== undefined && hasLabel(issue, label)
  );
  return column?.id ?? 'ready-col';
}

/**
 * What has to change on an issue to put it in a column. Only the columns for
 * open work say something about the workflow labels, so an issue in progress
 * keeps its label.
 *
 * @param {BoardColumn} column
 * @param {{ labels?: unknown }} issue
 * @returns {{ status: SettableStatus, add_labels: string[], remove_labels: string[] }}
 */
export function changesForColumn(column, issue) {
  if (column.status !== 'open') {
    return { status: column.status, add_labels: [], remove_labels: [] };
  }
  const { label } = column;
  return {
    status: column.status,
    add_labels: label && !hasLabel(issue, label) ? [label] : [],
    remove_labels: WORKFLOW_LABELS.filter(
      (other) => other !== label && hasLabel(issue, other)
    )
  };
}
