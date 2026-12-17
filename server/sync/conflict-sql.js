/**
 * @typedef {'agent' | 'server'} SyncRole
 */

/** Changes on almost every edit, or is derived. Losing one is not worth a comment. */
const SILENT_COLUMNS = new Set([
  'updated_at',
  'closed_at',
  'started_at',
  'last_activity',
  'compacted_at',
  'content_hash',
  'is_blocked'
]);

/**
 * These describe the status. When the status conflicts they follow it, or an
 * open issue would keep the close reason of the other side.
 */
const STATUS_COLUMNS = new Set([
  'closed_at',
  'close_reason',
  'closed_by_session'
]);

const CONFLICTS = 'dolt_conflicts_issues';

/**
 * Build the SQL that merges `branch` and resolves conflicts in one transaction.
 *
 * Rules: in the same column the server wins and the agent's value is kept as a
 * comment; notes of both sides are joined; `updated_at` is the latest. Both
 * computers must reach the same result on their own, so nothing here depends on
 * the clock, on chance, or on which side does the merge.
 *
 * Anything else, such as an issue that was deleted on one side and edited on
 * the other, stays a conflict. `dolt_commit` then fails and nothing is changed.
 *
 * @param {{ role: SyncRole, branch: string, columns: string[] }} options
 */
export function buildMergeSql({ role, branch, columns }) {
  const agent = role === 'agent' ? 'our' : 'their';
  const server = role === 'agent' ? 'their' : 'our';
  // The same in all statements, or a conflict is removed without a value.
  const is_resolvable =
    'base_id IS NOT NULL AND our_id IS NOT NULL AND their_id IS NOT NULL';

  /**
   * @param {string} column
   */
  const isConflict = (column) =>
    `(NOT (c.\`our_${column}\` <=> c.\`base_${column}\`)` +
    ` AND NOT (c.\`their_${column}\` <=> c.\`base_${column}\`)` +
    ` AND NOT (c.\`our_${column}\` <=> c.\`their_${column}\`))`;

  /**
   * @param {string} column
   */
  const mergedValue = (column) => {
    if (column === 'updated_at') {
      return 'GREATEST(c.our_updated_at, c.their_updated_at)';
    }
    const server_value = `c.\`${server}_${column}\``;
    let on_conflict = server_value;
    if (column === 'notes') {
      on_conflict = joinNotes(agent, server);
    }
    const merged =
      `CASE WHEN ${isConflict(column)} THEN ${on_conflict}` +
      ` WHEN NOT (c.\`our_${column}\` <=> c.\`base_${column}\`) THEN c.\`our_${column}\`` +
      ` ELSE c.\`their_${column}\` END`;
    return STATUS_COLUMNS.has(column)
      ? `CASE WHEN ${isConflict('status')} THEN ${server_value} ELSE ${merged} END`
      : merged;
  };

  const value_columns = columns.filter((column) => column !== 'id');
  const comments = value_columns
    .filter((column) => !SILENT_COLUMNS.has(column) && column !== 'notes')
    .map((column) => {
      const agent_value = `COALESCE(CAST(c.\`${agent}_${column}\` AS CHAR), '')`;
      const server_value = `COALESCE(CAST(c.\`${server}_${column}\` AS CHAR), '')`;
      const is_lost =
        column === 'close_reason'
          ? `(${isConflict(column)} OR (${isConflict('status')} AND ${agent_value} <> '' AND ${agent_value} <> ${server_value}))`
          : isConflict(column);
      const hash = `MD5(CONCAT_WS('|', c.our_id, '${column}', ${agent_value}, ${server_value}, GREATEST(c.our_updated_at, c.their_updated_at)))`;
      return `INSERT IGNORE INTO comments (id, issue_id, author, text, created_at)
SELECT ${toUuid(hash)}, c.our_id, 'beads-sync',
  CONCAT('Sync conflict in \`${column}\`: the value from the server was kept. The agent had written:\\n\\n', IF(${agent_value} = '', '(empty)', ${agent_value})),
  GREATEST(c.our_updated_at, c.their_updated_at)
FROM ${CONFLICTS} c WHERE ${is_resolvable} AND ${is_lost};`;
    });

  const assignments = value_columns
    .map((column) => `i.\`${column}\` = ${mergedValue(column)}`)
    .join(',\n  ');

  return [
    'SET @@autocommit = 0;',
    'SET @@dolt_allow_commit_conflicts = 1;',
    `CALL dolt_merge('${branch}');`,
    ...comments,
    `UPDATE issues i JOIN ${CONFLICTS} c ON i.id = c.our_id SET\n  ${assignments}\nWHERE ${is_resolvable};`,
    `DELETE FROM ${CONFLICTS} WHERE ${is_resolvable};`,
    // The id of a dependency comes from its two ends, so this is the same edge.
    ...(role === 'agent'
      ? [
          `UPDATE dependencies d JOIN dolt_conflicts_dependencies c ON d.id = c.our_id SET
  d.created_at = c.their_created_at, d.created_by = c.their_created_by, d.metadata = c.their_metadata, d.thread_id = c.their_thread_id
WHERE c.our_type = c.their_type;`
        ]
      : []),
    'DELETE FROM dolt_conflicts_dependencies WHERE our_type = their_type;',
    "CALL dolt_commit('-A', '-m', 'sync: merge and resolve conflicts');",
    ''
  ].join('\n');
}

/**
 * Join the notes of both sides. Notes usually only grow, and then the shared
 * beginning is not repeated.
 *
 * @param {string} agent - Column prefix of the agent's side.
 * @param {string} server - Column prefix of the server's side.
 */
function joinNotes(agent, server) {
  const extends_base =
    `LENGTH(c.base_notes) > 0 AND` +
    ` LEFT(c.${agent}_notes, CHAR_LENGTH(c.base_notes)) = c.base_notes`;
  return (
    `CASE WHEN c.${agent}_notes = '' THEN c.${server}_notes` +
    ` WHEN c.${server}_notes = '' THEN c.${agent}_notes` +
    ` WHEN ${extends_base} AND LEFT(c.${server}_notes, CHAR_LENGTH(c.base_notes)) = c.base_notes` +
    ` THEN CONCAT(c.${server}_notes, '\\n\\n', TRIM(LEADING '\\n' FROM SUBSTRING(c.${agent}_notes, CHAR_LENGTH(c.base_notes) + 1)))` +
    ` ELSE CONCAT(c.${server}_notes, '\\n\\n', c.${agent}_notes) END`
  );
}

/**
 * @param {string} hash - SQL expression for 32 hexadecimal digits.
 */
function toUuid(hash) {
  return `CONCAT_WS('-', SUBSTRING(${hash}, 1, 8), SUBSTRING(${hash}, 9, 4), SUBSTRING(${hash}, 13, 4), SUBSTRING(${hash}, 17, 4), SUBSTRING(${hash}, 21, 12))`;
}
