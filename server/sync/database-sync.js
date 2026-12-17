/**
 * @import { SyncConfig, SyncWorkspace } from './config.js'
 */
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { getBdBin } from '../bd.js';
import { findDoltManifest } from '../dolt-watcher.js';
import { debug } from '../logging.js';
import { CommandError, runCommand, tryCommand } from './command.js';
import { buildMergeSql } from './conflict-sql.js';

const log = debug('sync');

/** Name of the Dolt remote that points to the mirror on this computer. */
const REMOTE = 'sync';
const DATA_REF = 'refs/dolt/data';
const NETWORK_TIMEOUT_MS = 60_000;
/** These commands hold the database lock, and `bd` waits for it. */
const DATABASE_TIMEOUT_MS = 30_000;
const LOCK_WAIT_MS = 30_000;
const MAX_ROUNDS = 5;

/**
 * A conflict that the rules do not cover. A person has to resolve it.
 */
export class UnresolvedConflictError extends Error {}

/**
 * Exchange changes of one database with the hub.
 *
 * `bd` waits for the database lock without a time limit, and a Dolt push keeps
 * the lock during the whole transfer. So Dolt only talks to a mirror on this
 * computer, and plain `git` moves the data between the mirror and the hub
 * while the database is free. The push to the hub only succeeds while the hub
 * still has what was fetched, so it never overwrites a push of the other side.
 * Dolt itself does not guarantee that for a git remote.
 *
 * @param {SyncConfig} config
 * @param {SyncWorkspace} workspace
 * @returns {Promise<{ changed: boolean, merged: boolean }>}
 */
export async function syncDatabase(config, workspace) {
  const mirror_dir = path.join(config.state_dir, `${workspace.name}.git`);
  await ensureMirror(mirror_dir, getHubUrl(config, workspace));
  let merged = false;
  let changed = false;

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const hub_data = await fetchHub(config, mirror_dir);
    const database_dir = await ensureDatabase(workspace, mirror_dir, hub_data);
    const marker_path = path.join(config.state_dir, `${workspace.name}.synced`);
    if (
      readMarker(marker_path) === toMarker(readManifest(workspace), hub_data)
    ) {
      return { changed, merged };
    }
    changed = true;

    if (hub_data) {
      await dolt(database_dir, ['fetch', REMOTE]);
      if (await mergeHub(config, workspace, database_dir)) {
        merged = true;
      }
    }
    const manifest = readManifest(workspace);
    await dolt(database_dir, ['push', REMOTE, 'main']);
    if (await pushHub(config, mirror_dir, hub_data)) {
      // With the manifest from before the push, so a command that wrote since
      // then makes the next run start again.
      fs.writeFileSync(
        marker_path,
        toMarker(manifest, await readRef(mirror_dir))
      );
      return { changed, merged };
    }
    log('%s: the other side pushed first, round %d', workspace.name, round);
  }
  throw new Error('The other side kept pushing at the same time');
}

/**
 * Merge what the hub has.
 *
 * @param {SyncConfig} config
 * @param {SyncWorkspace} workspace
 * @param {string} database_dir
 * @returns {Promise<boolean>} Whether both sides had changes.
 */
async function mergeHub(config, workspace, database_dir) {
  const branch = `${REMOTE}/main`;
  const [{ ahead, behind }] = await query(
    database_dir,
    `SELECT (SELECT COUNT(*) FROM dolt_log('${branch}..main')) AS ahead,
            (SELECT COUNT(*) FROM dolt_log('main..${branch}')) AS behind`
  );
  // The merge is committed before the recompute, so a recompute that failed
  // has to be remembered for the next run.
  const recompute_path = path.join(
    config.state_dir,
    `${workspace.name}.recompute`
  );
  if (Number(behind) === 0) {
    await recomputeBlocked(workspace, recompute_path);
    return false;
  }
  if (Number(ahead) > 0) {
    fs.writeFileSync(recompute_path, '');
  }
  try {
    // Without conflicts this commits. With conflicts it changes nothing.
    await dolt(database_dir, ['sql', '-q', `CALL dolt_merge('${branch}')`]);
  } catch (err) {
    if (!(err instanceof CommandError) || !/conflict/i.test(err.output)) {
      throw err;
    }
    await resolveConflicts(config, database_dir, branch);
  }
  await recomputeBlocked(workspace, recompute_path);
  return Number(ahead) > 0;
}

/**
 * `is_blocked` is derived from all dependencies, so a merge can make it stale.
 *
 * @param {SyncWorkspace} workspace
 * @param {string} recompute_path - Exists while this still has to be done.
 */
async function recomputeBlocked(workspace, recompute_path) {
  if (!fs.existsSync(recompute_path)) {
    return;
  }
  await runCommand(getBdBin(), ['--sandbox', 'recompute-blocked'], {
    cwd: workspace.path,
    env: { BEADS_DIR: path.join(workspace.path, '.beads') },
    timeout_ms: LOCK_WAIT_MS
  });
  fs.rmSync(recompute_path, { force: true });
}

/**
 * @param {SyncConfig} config
 * @param {string} database_dir
 * @param {string} branch
 */
async function resolveConflicts(config, database_dir, branch) {
  const rows = await query(
    database_dir,
    `SELECT column_name AS name FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = 'issues'`
  );
  const sql = buildMergeSql({
    role: config.role,
    branch,
    columns: rows.map((row) => String(row.name))
  });
  try {
    await dolt(database_dir, ['sql'], sql);
  } catch (err) {
    if (err instanceof CommandError && !err.timed_out) {
      throw new UnresolvedConflictError(err.output.slice(-400));
    }
    throw err;
  }
}

/**
 * Run Dolt on a database. While `bd` has the lock Dolt refuses to write
 * instead of waiting, so this tries again.
 *
 * @param {string} cwd
 * @param {string[]} args
 * @param {string} [input]
 * @returns {Promise<string>}
 */
async function dolt(cwd, args, input) {
  const give_up_at = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    const result = await tryCommand('dolt', args, {
      cwd,
      input,
      timeout_ms: DATABASE_TIMEOUT_MS
    });
    if (result.code === 0) {
      return result.stdout;
    }
    const is_locked = /read only|locked by another/i.test(
      result.stdout + result.stderr
    );
    if (!is_locked || Date.now() > give_up_at) {
      throw new CommandError(`dolt ${args[0]}`, result);
    }
    await sleep(50 + Math.random() * 100);
  }
}

/**
 * @param {string} database_dir
 * @param {string} sql
 * @returns {Promise<Record<string, unknown>[]>}
 */
async function query(database_dir, sql) {
  const out = await dolt(database_dir, ['sql', '-r', 'json', '-q', sql]);
  return JSON.parse(out).rows ?? [];
}

/**
 * @param {string} mirror_dir
 * @param {string} hub_url
 */
async function ensureMirror(mirror_dir, hub_url) {
  if (!fs.existsSync(mirror_dir)) {
    const new_dir = `${mirror_dir}.new`;
    fs.rmSync(new_dir, { recursive: true, force: true });
    await git(path.dirname(mirror_dir), [
      'init',
      '--quiet',
      '--bare',
      '--initial-branch=main',
      new_dir
    ]);
    // Dolt refuses a repository without a branch.
    const tree = await git(new_dir, ['mktree'], '');
    const commit = await git(new_dir, [
      '-c',
      'user.name=beads-sync',
      '-c',
      'user.email=beads-sync@localhost',
      'commit-tree',
      '-m',
      'Beads data is in refs/dolt/data',
      tree.trim()
    ]);
    await git(new_dir, ['update-ref', 'refs/heads/main', commit.trim()]);
    await git(new_dir, ['remote', 'add', 'hub', hub_url]);
    fs.renameSync(new_dir, mirror_dir);
  }
  await git(mirror_dir, ['remote', 'set-url', 'hub', hub_url]);
}

/**
 * Make the mirror equal to the hub. A push that the hub never got is still in
 * the database, so nothing is lost.
 *
 * @param {SyncConfig} config
 * @param {string} mirror_dir
 * @returns {Promise<string>} What the hub has. Empty when there is no data yet.
 */
async function fetchHub(config, mirror_dir) {
  const refs = await gitNetwork(config, mirror_dir, ['ls-remote', 'hub']);
  if (!refs.includes(DATA_REF)) {
    await git(mirror_dir, ['update-ref', '-d', DATA_REF]);
    return '';
  }
  await gitNetwork(config, mirror_dir, [
    'fetch',
    '--quiet',
    '--no-tags',
    'hub',
    `+${DATA_REF}:${DATA_REF}`
  ]);
  return readRef(mirror_dir);
}

/**
 * Dolt replaces the history of the ref by a single commit once it has 64
 * commits, so this is not always a fast-forward. The lease makes that safe.
 *
 * @param {SyncConfig} config
 * @param {string} mirror_dir
 * @param {string} hub_data - What the hub had when this side fetched.
 * @returns {Promise<boolean>} False when the other side pushed first.
 */
async function pushHub(config, mirror_dir, hub_data) {
  const result = await tryCommand(
    'git',
    [
      'push',
      '--porcelain',
      `--force-with-lease=${DATA_REF}:${hub_data}`,
      'hub',
      `${DATA_REF}:${DATA_REF}`
    ],
    {
      cwd: mirror_dir,
      env: networkEnv(config),
      timeout_ms: NETWORK_TIMEOUT_MS
    }
  );
  if (result.code === 0) {
    return true;
  }
  if (
    /\[(remote )?rejected\]|cannot lock ref/.test(result.stdout + result.stderr)
  ) {
    return false;
  }
  throw new CommandError('git push', result);
}

/**
 * Create the database from the hub when this computer does not have it, and
 * connect it to the mirror.
 *
 * @param {SyncWorkspace} workspace
 * @param {string} mirror_dir
 * @param {string} hub_data
 * @returns {Promise<string>} Folder of the Dolt database.
 */
async function ensureDatabase(workspace, mirror_dir, hub_data) {
  const beads_dir = path.join(workspace.path, '.beads');
  const mirror_url = `git+file://${mirror_dir}`;
  if (!findDoltManifest(beads_dir)) {
    if (fs.existsSync(path.join(beads_dir, 'metadata.json'))) {
      throw new Error(`${beads_dir} is not an embedded Dolt database`);
    }
    if (!hub_data) {
      throw new Error(`No database in ${beads_dir} and none on the hub`);
    }
    await cloneDatabase(workspace, beads_dir, mirror_url);
  }
  const manifest_path = String(findDoltManifest(beads_dir));
  const database_dir = path.resolve(manifest_path, '../../..');
  const remotes = JSON.parse(
    fs.readFileSync(path.join(database_dir, '.dolt/repo_state.json'), 'utf8')
  ).remotes;
  if (remotes?.[REMOTE]?.url !== mirror_url) {
    if (remotes?.[REMOTE]) {
      await dolt(database_dir, ['remote', 'remove', REMOTE]);
    }
    await dolt(database_dir, ['remote', 'add', REMOTE, mirror_url]);
  }
  return database_dir;
}

/**
 * @param {SyncWorkspace} workspace
 * @param {string} beads_dir
 * @param {string} mirror_url
 */
async function cloneDatabase(workspace, beads_dir, mirror_url) {
  const new_dir = `${beads_dir}.new`;
  const data_dir = path.join(new_dir, 'embeddeddolt');
  fs.rmSync(new_dir, { recursive: true, force: true });
  fs.mkdirSync(data_dir, { recursive: true, mode: 0o700 });
  await dolt(data_dir, [
    'clone',
    '--remote',
    REMOTE,
    mirror_url,
    workspace.name
  ]);
  const [project] = await query(
    path.join(data_dir, workspace.name),
    "SELECT value FROM metadata WHERE `key` = '_project_id'"
  );
  fs.writeFileSync(
    path.join(new_dir, 'metadata.json'),
    JSON.stringify(
      {
        database: 'dolt',
        backend: 'dolt',
        dolt_mode: 'embedded',
        dolt_database: workspace.name,
        project_id: project?.value
      },
      null,
      2
    )
  );
  fs.chmodSync(new_dir, 0o700);
  fs.renameSync(new_dir, beads_dir);
}

/**
 * @param {string} cwd
 * @param {string[]} args
 * @param {string} [input]
 */
function git(cwd, args, input) {
  return runCommand('git', args, { cwd, input, timeout_ms: 30_000 });
}

/**
 * @param {SyncConfig} config
 * @param {string} cwd
 * @param {string[]} args
 */
function gitNetwork(config, cwd, args) {
  return runCommand('git', args, {
    cwd,
    env: networkEnv(config),
    timeout_ms: NETWORK_TIMEOUT_MS
  });
}

/**
 * @param {SyncConfig} config
 */
function networkEnv(config) {
  return {
    GIT_TERMINAL_PROMPT: '0',
    ...(config.remote
      ? { GIT_SSH_COMMAND: ['ssh', ...config.remote.ssh_args].join(' ') }
      : {})
  };
}

/**
 * @param {string} mirror_dir
 * @returns {Promise<string>} Empty when there is no data yet.
 */
async function readRef(mirror_dir) {
  const { stdout } = await tryCommand(
    'git',
    ['rev-parse', '--verify', '--quiet', DATA_REF],
    { cwd: mirror_dir, timeout_ms: 30_000 }
  );
  return stdout.trim();
}

/**
 * What the hub has, without fetching it. Only for a hub on this computer.
 *
 * @param {SyncConfig} config
 * @param {SyncWorkspace} workspace
 */
export async function readHub(config, workspace) {
  const result = await tryCommand(
    'git',
    ['ls-remote', getHubUrl(config, workspace), DATA_REF],
    { timeout_ms: 30_000 }
  );
  return result.stdout;
}

/**
 * @param {SyncConfig} config
 * @param {SyncWorkspace} workspace
 */
function getHubUrl(config, workspace) {
  return config.hub.replaceAll('{name}', workspace.name);
}

/**
 * The manifest changes with every write and no read, see `dolt-watcher.js`.
 *
 * @param {SyncWorkspace} workspace
 */
export function readManifest(workspace) {
  const manifest_path = findDoltManifest(path.join(workspace.path, '.beads'));
  return manifest_path ? fs.readFileSync(manifest_path, 'utf8') : '';
}

/**
 * @param {string} manifest
 * @param {string} hub_data
 */
function toMarker(manifest, hub_data) {
  return `${hub_data}\n${manifest}`;
}

/**
 * @param {string} marker_path
 */
function readMarker(marker_path) {
  try {
    return fs.readFileSync(marker_path, 'utf8');
  } catch {
    return '';
  }
}
