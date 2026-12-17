/**
 * @import { SyncConfig, SyncRemote, SyncWorkspace } from './config.js'
 */
import fs from 'node:fs';
import path from 'node:path';
import { runCommand } from './command.js';

const TIMEOUT_MS = 10 * 60_000;

/**
 * Exchange images with the server. File names are unique and files never
 * change, so this only adds what the other side misses.
 *
 * @param {SyncConfig} config
 * @param {SyncWorkspace} workspace
 * @param {{ pull_only?: boolean }} [options]
 */
export async function syncAttachments(config, workspace, options = {}) {
  const { remote } = config;
  if (!remote) {
    return;
  }
  const local_dir = path.join(config.attachments_dir, workspace.name);
  const remote_dir = `${remote.host}:${remote.attachments_dir}/${workspace.name}/`;
  fs.mkdirSync(local_dir, { recursive: true });
  // A name that starts with a dot is a file that is still being written.
  const add_only = ['--ignore-existing', '--exclude=.*'];
  if (!options.pull_only) {
    await rsync(remote, [...add_only, `${local_dir}/`, remote_dir]);
  }
  await rsync(remote, [...add_only, remote_dir, `${local_dir}/`]);
}

/**
 * Copy Markdown specs to the server, where the UI shows them.
 *
 * @param {SyncConfig} config
 * @param {SyncWorkspace} workspace
 */
export async function pushSpecs(config, workspace) {
  const { remote } = config;
  const folders = workspace.specs.filter((folder) =>
    fs.existsSync(path.join(workspace.path, folder))
  );
  if (!remote || folders.length === 0) {
    return;
  }
  await rsync(
    remote,
    [
      '--relative',
      '--prune-empty-dirs',
      '--exclude=node_modules',
      '--exclude=.*',
      '--include=*/',
      '--include=*.md',
      '--exclude=*',
      ...folders,
      `${remote.host}:${remote.workspaces_dir}/${workspace.name}/`
    ],
    workspace.path
  );
}

/**
 * @param {SyncRemote} remote
 * @param {string[]} args
 * @param {string} [cwd]
 */
async function rsync(remote, args, cwd) {
  await runCommand(
    'rsync',
    [
      '--recursive',
      '--times',
      '--timeout=30',
      '-e',
      ['ssh', ...remote.ssh_args].join(' '),
      ...(remote.rsync_path ? [`--rsync-path=${remote.rsync_path}`] : []),
      ...args
    ],
    { cwd, timeout_ms: TIMEOUT_MS }
  );
}
