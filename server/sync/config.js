/**
 * @import { SyncRole } from './conflict-sql.js'
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * @typedef {Object} SyncWorkspace
 * @property {string} name - Name of the Dolt database, also used for the hub.
 * @property {string} path - Folder that contains `.beads`.
 * @property {string[]} specs - Folders inside it whose Markdown files go to the server.
 */
/**
 * @typedef {Object} SyncRemote
 * @property {string} host - SSH destination of the server.
 * @property {string[]} ssh_args - Extra arguments for `ssh`.
 * @property {string} state_dir - `state_dir` of the server.
 * @property {string} attachments_dir
 * @property {string} workspaces_dir - Folder with one folder per workspace.
 * @property {string | undefined} rsync_path - Command that runs `rsync` on the server.
 */
/**
 * @typedef {Object} SyncConfig
 * @property {SyncRole} role - `agent` where agents work, `server` on the server.
 * @property {string} hub - Git URL, in which `{name}` is the workspace name.
 * @property {string} state_dir
 * @property {string} attachments_dir
 * @property {SyncRemote | null} remote - Only for the side that connects.
 * @property {SyncWorkspace[]} workspaces
 */

/**
 * The file with the addresses and workspaces. It is not part of the repository.
 *
 * @param {Record<string, string | undefined>} [env]
 */
export function getSyncConfigPath(env = process.env) {
  return (
    env.BDUI_SYNC_CONFIG ?? path.join(os.homedir(), '.config/bdui/sync.json')
  );
}

/**
 * @param {string} config_path
 * @returns {SyncConfig}
 */
export function readSyncConfig(config_path) {
  const raw = JSON.parse(fs.readFileSync(config_path, 'utf8'));
  if (raw.role !== 'agent' && raw.role !== 'server') {
    throw new Error(`${config_path}: role must be "agent" or "server"`);
  }
  if (!Array.isArray(raw.workspaces)) {
    throw new Error(`${config_path}: workspaces must be a list`);
  }
  return {
    role: raw.role,
    hub: requireString(raw, 'hub'),
    state_dir: toPath(requireString(raw, 'state_dir')),
    attachments_dir: toPath(requireString(raw, 'attachments_dir')),
    remote: raw.remote
      ? {
          host: requireString(raw.remote, 'host'),
          ssh_args: [
            '-o',
            'BatchMode=yes',
            '-o',
            'ConnectTimeout=5',
            '-o',
            'ServerAliveInterval=5',
            '-o',
            'ServerAliveCountMax=3',
            ...(raw.remote.ssh_args ?? [])
          ],
          state_dir: requireRemotePath(raw.remote, 'state_dir'),
          attachments_dir: requireRemotePath(raw.remote, 'attachments_dir'),
          workspaces_dir: requireRemotePath(raw.remote, 'workspaces_dir'),
          rsync_path: raw.remote.rsync_path
        }
      : null,
    workspaces: raw.workspaces.map((/** @type {any} */ workspace) => {
      const name = requireString(workspace, 'name');
      // It becomes part of file names and commands.
      if (!/^\w[\w-]*$/.test(name)) {
        throw new Error(`${config_path}: invalid workspace name "${name}"`);
      }
      return {
        name,
        path: toPath(requireString(workspace, 'path')),
        specs: workspace.specs ?? []
      };
    })
  };
}

/**
 * @param {any} source
 * @param {string} key
 * @returns {string}
 */
function requireString(source, key) {
  if (typeof source[key] !== 'string' || source[key] === '') {
    throw new Error(`Sync config: "${key}" is missing`);
  }
  return source[key];
}

/**
 * A path that becomes part of a command in the shell of the server.
 *
 * @param {any} source
 * @param {string} key
 * @returns {string}
 */
function requireRemotePath(source, key) {
  const value = requireString(source, key);
  if (!/^[\w./-]+$/.test(value)) {
    throw new Error(`Sync config: "${key}" has characters that do not work`);
  }
  return value;
}

/**
 * @param {string} value
 */
function toPath(value) {
  return path.resolve(value.replace(/^~(?=\/|$)/, os.homedir()));
}
