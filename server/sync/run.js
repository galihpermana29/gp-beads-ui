/**
 * @import { SyncConfig, SyncRemote, SyncWorkspace } from './config.js'
 * @import { SyncStatus, WorkspaceStatus } from './status.js'
 */
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isProcessRunning } from '../cli/daemon.js';
import { deleteExpiredFiles } from './cleanup.js';
import { tryCommand } from './command.js';
import {
  UnresolvedConflictError,
  readHub,
  readManifest,
  syncDatabase
} from './database-sync.js';
import { pushSpecs, syncAttachments } from './files-sync.js';
import { selectNotices, showNotification } from './notify.js';
import {
  OWN_STATUS,
  PEER_STATUS,
  parseStatus,
  readStatus,
  writeJson
} from './status.js';

const NOTICES = 'notices.json';
const LOCK = 'sync.lock';
/** A run touches its lock every minute, so a lock this old is left over. */
const STALE_LOCK_MS = 30 * 60_000;
const LOCK_TOUCH_MS = 60_000;
const INTERVAL_MS = 60_000;
const POLL_INTERVAL_MS = 5_000;
/** `ssh` exits with this code when it could not connect. */
const SSH_FAILED = 255;
/** The server answered, but did not let this computer in. */
const SSH_REFUSED = /Permission denied|Host key verification failed/i;

/**
 * Sync all workspaces once.
 *
 * @param {SyncConfig} config
 * @returns {Promise<{ is_ok: boolean, is_changed: boolean }>} `is_ok` is false
 * when something has to be looked at. A server that is not reachable is normal
 * for a laptop, so that is fine.
 */
export async function runSync(config) {
  fs.mkdirSync(config.state_dir, { recursive: true, mode: 0o700 });
  const lock_path = path.join(config.state_dir, LOCK);
  if (!takeLock(lock_path)) {
    console.log('Another sync is running.');
    return { is_ok: true, is_changed: false };
  }
  const touch_timer = setInterval(() => touchLock(lock_path), LOCK_TOUCH_MS);
  try {
    const contact = await contactServer(config);
    const own = readStatus(config.state_dir, OWN_STATUS);
    /** @type {SyncStatus} */
    const status = { workspaces: {} };
    let is_changed = false;
    for (const workspace of config.workspaces) {
      const previous = own.workspaces[workspace.name];
      if (contact.is_offline) {
        status.workspaces[workspace.name] = {
          state: 'offline',
          last_success: previous?.last_success ?? null,
          failures: previous?.failures ?? 0,
          message: contact.message
        };
        continue;
      }
      const result = await syncWorkspace(config, workspace, previous);
      status.workspaces[workspace.name] = result.status;
      is_changed ||= result.is_changed;
    }
    writeJson(path.join(config.state_dir, OWN_STATUS), status);
    if (config.role === 'agent') {
      await reportStatus(config, status, contact.is_offline);
    }
    const is_ok = Object.values(status.workspaces).every(
      ({ state }) => state === 'ok' || state === 'offline'
    );
    return { is_ok, is_changed };
  } finally {
    clearInterval(touch_timer);
    if (isOwnLock(lock_path)) {
      fs.rmSync(lock_path, { force: true });
    }
  }
}

/**
 * Keep syncing, for the server. A change on either side is exchanged within
 * seconds, but at most once a minute.
 *
 * @param {SyncConfig} config
 * @param {AbortSignal} signal
 */
export async function runSyncLoop(config, signal) {
  let last_run = 0;
  let last_exchange = 0;
  let last_seen = '';
  while (!signal.aborted) {
    const now = Date.now();
    const is_changed = (await readSignature(config)) !== last_seen;
    // Also without a change, so `last_success` stays current.
    if (
      now - last_run >= INTERVAL_MS ||
      (is_changed && now - last_exchange >= INTERVAL_MS)
    ) {
      last_run = now;
      const { is_changed: is_exchanged } = await runSync(config);
      if (is_exchanged) {
        last_exchange = now;
      }
      last_seen = await readSignature(config);
    }
    await sleep(POLL_INTERVAL_MS, undefined, { signal }).catch(() => {});
  }
}

/**
 * Changes with every write to a database on this computer or on the hub.
 *
 * @param {SyncConfig} config
 */
async function readSignature(config) {
  const parts = await Promise.all(
    config.workspaces.map(async (workspace) => [
      readManifest(workspace),
      await readHub(config, workspace)
    ])
  );
  return JSON.stringify(parts);
}

/**
 * @param {SyncConfig} config
 * @param {SyncWorkspace} workspace
 * @param {WorkspaceStatus | undefined} previous
 * @returns {Promise<{ status: WorkspaceStatus, is_changed: boolean }>}
 */
async function syncWorkspace(config, workspace, previous) {
  const attachments_dir = path.join(config.attachments_dir, workspace.name);
  const started = Date.now();
  try {
    await deleteExpiredFiles(attachments_dir);
    // Before the database, so an issue never shows an image that is not there.
    await syncAttachments(config, workspace);
    await pushSpecs(config, workspace);
    const { changed, merged } = await syncDatabase(config, workspace);
    if (changed) {
      // The same, for issues that just came from the server.
      await syncAttachments(config, workspace, { pull_only: true });
    }
    await deleteExpiredFiles(attachments_dir);
    if (changed) {
      console.log(
        '%s %s: synced in %d ms%s',
        new Date().toISOString(),
        workspace.name,
        Date.now() - started,
        merged ? ', both sides had changes' : ''
      );
    }
    return {
      is_changed: changed,
      status: {
        state: 'ok',
        // The start: a change during the sync can still be missing.
        last_success: new Date(started).toISOString(),
        failures: 0,
        message: ''
      }
    };
  } catch (err) {
    const message = /** @type {Error} */ (err).message;
    console.error(
      '%s %s: %s',
      new Date().toISOString(),
      workspace.name,
      message
    );
    return {
      is_changed: false,
      status: {
        state: err instanceof UnresolvedConflictError ? 'conflict' : 'failed',
        last_success: previous?.last_success ?? null,
        failures: (previous?.failures ?? 0) + 1,
        message
      }
    };
  }
}

/**
 * Check that the server is reachable and get its status in the same request.
 *
 * @param {SyncConfig} config
 * @returns {Promise<{ is_offline: boolean, message: string }>}
 */
async function contactServer(config) {
  const { remote } = config;
  if (!remote) {
    return { is_offline: false, message: '' };
  }
  const result = await ssh(remote, `cat '${remote.state_dir}/${OWN_STATUS}'`);
  if (result.code === SSH_FAILED && SSH_REFUSED.test(result.stderr)) {
    // Every workspace fails on this, so it is reported like any other failure.
    return { is_offline: false, message: '' };
  }
  if (result.code === SSH_FAILED || result.timed_out) {
    return { is_offline: true, message: result.stderr.trim().slice(-200) };
  }
  writeJson(
    path.join(config.state_dir, PEER_STATUS),
    parseStatus(result.stdout)
  );
  return { is_offline: false, message: '' };
}

/**
 * Tell the user about problems, and the server when this side last synced.
 *
 * @param {SyncConfig} config
 * @param {SyncStatus} status
 * @param {boolean} is_offline
 */
async function reportStatus(config, status, is_offline) {
  const notices_path = path.join(config.state_dir, NOTICES);
  /** @type {{ reported: string[], offline_since: string | null }} */
  let notices = { reported: [], offline_since: null };
  try {
    notices = JSON.parse(fs.readFileSync(notices_path, 'utf8'));
  } catch {
    // Nothing was reported yet.
  }
  const now = Date.now();
  const offline_since = is_offline
    ? (notices.offline_since ?? new Date(now).toISOString())
    : null;
  const { messages, reported } = selectNotices({
    own: status,
    peer: readStatus(config.state_dir, PEER_STATUS),
    is_offline,
    offline_since,
    now,
    reported: notices.reported
  });
  writeJson(notices_path, { reported, offline_since });
  for (const message of messages) {
    console.error(message);
    await showNotification(message);
  }
  const { remote } = config;
  if (remote && !is_offline) {
    const peer_path = `${remote.state_dir}/${PEER_STATUS}`;
    await ssh(
      remote,
      `cat > '${peer_path}.new' && mv '${peer_path}.new' '${peer_path}'`,
      JSON.stringify(status)
    );
  }
}

/**
 * @param {SyncRemote} remote
 * @param {string} command
 * @param {string} [input]
 */
function ssh(remote, command, input) {
  return tryCommand('ssh', [...remote.ssh_args, remote.host, command], {
    input,
    timeout_ms: 20_000
  });
}

/**
 * @param {string} lock_path
 * @returns {boolean}
 */
function takeLock(lock_path) {
  for (;;) {
    try {
      fs.writeFileSync(lock_path, String(process.pid), { flag: 'wx' });
      return true;
    } catch (err) {
      if (/** @type {NodeJS.ErrnoException} */ (err).code !== 'EEXIST') {
        throw err;
      }
    }
    try {
      const pid = Number(fs.readFileSync(lock_path, 'utf8'));
      const age_ms = Date.now() - fs.statSync(lock_path).mtimeMs;
      // In a container the new process often has the id of the old one.
      if (
        pid !== process.pid &&
        isProcessRunning(pid) &&
        age_ms < STALE_LOCK_MS
      ) {
        return false;
      }
      fs.rmSync(lock_path, { force: true });
    } catch {
      // It was released in the meantime.
    }
  }
}

/**
 * @param {string} lock_path
 * @returns {boolean}
 */
function isOwnLock(lock_path) {
  try {
    return fs.readFileSync(lock_path, 'utf8') === String(process.pid);
  } catch {
    return false;
  }
}

/**
 * @param {string} lock_path
 */
function touchLock(lock_path) {
  if (isOwnLock(lock_path)) {
    const now = new Date();
    fs.utimesSync(lock_path, now, now);
  }
}
