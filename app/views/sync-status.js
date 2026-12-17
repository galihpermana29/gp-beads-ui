import { html, nothing, render } from 'lit-html';

const POLL_INTERVAL_MS = 30_000;
/** The Mac connects every 5 minutes, so longer than this is not normal. */
const STALE_MS = 15 * 60_000;

/**
 * @typedef {{ last_sync: string | null, state: 'ok' | 'failed' | 'conflict' | 'offline', message: string }} SyncStatus
 */

/**
 * Show in the header when this workspace was last in sync with the other
 * computer. Shows nothing for a workspace that is not synced.
 *
 * @param {HTMLElement} mount_element
 */
export function createSyncStatus(mount_element) {
  /** Ask the server again and show the answer. */
  const refresh = async () => {
    try {
      const response = await fetch('/api/sync-status');
      const { sync } = await response.json();
      render(sync ? template(sync, Date.now()) : nothing, mount_element);
    } catch {
      // Keep what is shown. The time in it does not get newer by itself.
    }
  };
  void refresh();
  setInterval(refresh, POLL_INTERVAL_MS);
  document.addEventListener('visibilitychange', refresh);

  return { refresh };
}

/**
 * @param {SyncStatus} sync
 * @param {number} now
 */
function template({ last_sync, state, message }, now) {
  const age_ms = last_sync ? now - Date.parse(last_sync) : Infinity;
  const is_problem = state === 'conflict' || state === 'failed';
  const time = last_sync ? `Synced ${formatAge(age_ms)}` : 'Not synced yet';
  const label = { conflict: 'Sync conflict', failed: 'Sync failed' };
  const text = is_problem
    ? `${label[/** @type {'conflict' | 'failed'} */ (state)]} · ${time.toLowerCase()}`
    : time;
  const title = [
    last_sync ? `Last sync: ${new Date(last_sync).toLocaleString()}` : '',
    message.slice(0, 300)
  ]
    .filter(Boolean)
    .join('\n');
  return html`<span
    class="sync-status ${is_problem ? 'is-problem' : ''} ${age_ms > STALE_MS
      ? 'is-stale'
      : ''}"
    title=${title}
    >${text}</span
  >`;
}

/**
 * @param {number} age_ms
 */
export function formatAge(age_ms) {
  const minutes = Math.floor(age_ms / 60_000);
  if (minutes < 1) {
    return 'just now';
  }
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`;
}
