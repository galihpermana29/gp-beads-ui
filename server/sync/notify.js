/**
 * @import { SyncStatus } from './status.js'
 */
import { tryCommand } from './command.js';

const FAILURES_BEFORE_NOTICE = 3;
const OFFLINE_BEFORE_NOTICE_MS = 24 * 60 * 60_000;

/**
 * Decide what to tell the user. Every problem is reported once; it is reported
 * again only after it went away and came back.
 *
 * @param {{ own: SyncStatus, peer: SyncStatus, is_offline: boolean, offline_since: string | null, now: number, reported: string[] }} input
 * @returns {{ messages: string[], reported: string[] }} `reported` is the input for the next time.
 */
export function selectNotices(input) {
  /** @type {Map<string, string>} */
  const problems = new Map();
  for (const [side, status] of Object.entries({
    Mac: input.own,
    server: input.peer
  })) {
    for (const [name, workspace] of Object.entries(status.workspaces)) {
      if (workspace.state === 'conflict') {
        problems.set(
          `conflict ${side} ${name}`,
          `${name}: a conflict on the ${side} has to be resolved by hand. The sync of this database is stopped.`
        );
      } else if (
        workspace.state === 'failed' &&
        workspace.failures >= FAILURES_BEFORE_NOTICE
      ) {
        problems.set(
          `failed ${side} ${name}`,
          `${name}: the sync on the ${side} failed ${workspace.failures} times. ${workspace.message.slice(0, 120)}`
        );
      }
    }
  }
  if (
    input.is_offline &&
    input.offline_since &&
    input.now - Date.parse(input.offline_since) >= OFFLINE_BEFORE_NOTICE_MS
  ) {
    problems.set('offline', 'The server has not been reachable for 24 hours.');
  }
  return {
    messages: [...problems]
      .filter(([key]) => !input.reported.includes(key))
      .map(([, message]) => message),
    reported: [...problems.keys()]
  };
}

/**
 * Show a notification on macOS.
 *
 * @param {string} message
 */
export async function showNotification(message) {
  if (process.platform !== 'darwin') {
    return;
  }
  // As an argument, so that the message cannot become part of the script.
  await tryCommand(
    'osascript',
    [
      '-e',
      'on run argv',
      '-e',
      'display notification (item 1 of argv) with title "Beads sync"',
      '-e',
      'end run',
      message
    ],
    { timeout_ms: 10_000 }
  );
}
