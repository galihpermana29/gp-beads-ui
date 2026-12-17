/**
 * @import { SyncConfig } from './config.js'
 */
import fs from 'node:fs';
import path from 'node:path';
import { getSyncConfigPath, readSyncConfig } from './config.js';

/**
 * @typedef {Object} WorkspaceStatus
 * @property {'ok' | 'failed' | 'conflict' | 'offline'} state
 * @property {string | null} last_success - ISO date.
 * @property {number} failures - Failures in a row while the server was reachable.
 * @property {string} message
 */
/**
 * @typedef {{ workspaces: Record<string, WorkspaceStatus> }} SyncStatus
 */

/** Status of this computer, and a copy of the status of the other one. */
export const OWN_STATUS = 'status.json';
export const PEER_STATUS = 'peer-status.json';

/**
 * @param {string} text
 * @returns {SyncStatus}
 */
export function parseStatus(text) {
  try {
    const status = JSON.parse(text);
    return typeof status?.workspaces === 'object' && status.workspaces
      ? status
      : { workspaces: {} };
  } catch {
    return { workspaces: {} };
  }
}

/**
 * @param {string} state_dir
 * @param {string} file_name
 */
export function readStatus(state_dir, file_name) {
  try {
    return parseStatus(
      fs.readFileSync(path.join(state_dir, file_name), 'utf8')
    );
  } catch {
    return parseStatus('');
  }
}

/**
 * Write a file so that a reader never sees half of it.
 *
 * @param {string} file_path
 * @param {unknown} value
 */
export function writeJson(file_path, value) {
  const new_path = `${file_path}.new`;
  fs.writeFileSync(new_path, JSON.stringify(value, null, 2));
  fs.renameSync(new_path, file_path);
}

/**
 * What the UI shows about the sync of a workspace.
 *
 * Data is as old as the side that synced longest ago: the server can be in
 * sync with the hub while the Mac has been off for a day.
 *
 * @param {string} workspace_dir
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ last_sync: string | null, state: WorkspaceStatus['state'], message: string } | null} Null when this workspace is not synced.
 */
export function getWorkspaceSyncStatus(workspace_dir, env = process.env) {
  /** @type {SyncConfig} */
  let config;
  try {
    config = readSyncConfig(getSyncConfigPath(env));
  } catch {
    return null;
  }
  const workspace = config.workspaces.find(
    (candidate) => candidate.path === path.resolve(workspace_dir)
  );
  if (!workspace) {
    return null;
  }
  const own = readStatus(config.state_dir, OWN_STATUS).workspaces[
    workspace.name
  ];
  const peer = readStatus(config.state_dir, PEER_STATUS).workspaces[
    workspace.name
  ];
  const problem = [own, peer].find(
    (status) => status?.state === 'conflict' || status?.state === 'failed'
  );
  const last_sync =
    own?.last_success && peer?.last_success
      ? [own.last_success, peer.last_success].sort()[0]
      : null;
  return {
    last_sync,
    state: problem?.state ?? own?.state ?? 'offline',
    message: problem?.message ?? ''
  };
}
