import fs from 'node:fs';
import path from 'node:path';
import { debug } from './logging.js';

const log = debug('dolt-watcher');

/**
 * Find the Dolt manifest of an embedded-Dolt workspace.
 *
 * The manifest holds the root hash of the database. Every write changes it and
 * no read does, which makes it the only file in `.beads` that tells the two
 * apart: `bd show` touches `last-touched`, `bd label` does not, and any command
 * touches the files around the manifest.
 *
 * @param {string} beads_dir - Path to the `.beads` directory.
 * @returns {string | null}
 */
export function findDoltManifest(beads_dir) {
  const embedded_dir = path.join(beads_dir, 'embeddeddolt');
  try {
    const metadata = JSON.parse(
      fs.readFileSync(path.join(beads_dir, 'metadata.json'), 'utf8')
    );
    const manifest_path = path.join(
      embedded_dir,
      String(metadata.dolt_database),
      '.dolt',
      'noms',
      'manifest'
    );
    return fs.existsSync(manifest_path) ? manifest_path : null;
  } catch {
    return null;
  }
}

/**
 * Watch a Dolt manifest and call back only when the database content changed.
 *
 * Checks are throttled rather than debounced, so a steady stream of `bd`
 * commands cannot postpone a refresh forever. A change that arrives during the
 * cooldown is reported when the cooldown ends; it is never dropped.
 *
 * @param {string} manifest_path
 * @param {() => void} onChange
 * @param {{ debounce_ms: number, cooldown_ms: number }} options
 * @returns {{ close: () => void }}
 */
export function watchDoltManifest(manifest_path, onChange, options) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let cooldown_until = 0;
  let last_content = readManifest(manifest_path);

  const check = () => {
    timer = undefined;
    const content = readManifest(manifest_path);
    if (content === null || content === last_content) {
      return;
    }
    last_content = content;
    cooldown_until = Date.now() + options.cooldown_ms;
    log('database root changed');
    onChange();
  };

  // The manifest is replaced by rename, so the directory is watched instead of
  // the file: a watch on the file would follow the old inode.
  const watcher = fs.watch(
    path.dirname(manifest_path),
    { persistent: true },
    (_event_type, filename) => {
      if (timer || (filename && String(filename) !== 'manifest')) {
        return;
      }
      timer = setTimeout(
        check,
        Math.max(options.debounce_ms, cooldown_until - Date.now())
      );
      timer.unref();
    }
  );

  return {
    close() {
      clearTimeout(timer);
      watcher.close();
    }
  };
}

/**
 * @param {string} manifest_path
 * @returns {string | null}
 */
function readManifest(manifest_path) {
  try {
    return fs.readFileSync(manifest_path, 'utf8');
  } catch {
    return null;
  }
}
