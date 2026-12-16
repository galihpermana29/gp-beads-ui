import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { findDoltManifest, watchDoltManifest } from './dolt-watcher.js';

/** @type {string} */
let beads_dir;
/** @type {string} */
let manifest_path;
/** @type {{ close: () => void } | undefined} */
let watcher;

/**
 * Replace the manifest like Dolt does: write a new file, then rename it.
 *
 * @param {string} content
 */
function writeManifest(content) {
  fs.writeFileSync(`${manifest_path}.new`, content);
  fs.renameSync(`${manifest_path}.new`, manifest_path);
}

/**
 * @param {number} ms
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeEach(() => {
  beads_dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-dolt-'));
  const noms_dir = path.join(beads_dir, 'embeddeddolt/demo/.dolt/noms');
  fs.mkdirSync(noms_dir, { recursive: true });
  fs.writeFileSync(
    path.join(beads_dir, 'metadata.json'),
    JSON.stringify({ dolt_database: 'demo' })
  );
  manifest_path = path.join(noms_dir, 'manifest');
  writeManifest('root-1');
});

afterEach(() => {
  watcher?.close();
  watcher = undefined;
  fs.rmSync(beads_dir, { recursive: true, force: true });
});

describe('server/dolt-watcher', () => {
  test('finds the manifest, or returns null without one', () => {
    expect(findDoltManifest(beads_dir)).toBe(manifest_path);
    fs.rmSync(manifest_path);
    expect(findDoltManifest(beads_dir)).toBeNull();
    expect(findDoltManifest(path.join(beads_dir, 'missing'))).toBeNull();
  });

  test('reports each write, also one during the cooldown', async () => {
    const onChange = vi.fn();
    watcher = watchDoltManifest(manifest_path, onChange, {
      debounce_ms: 10,
      cooldown_ms: 300
    });
    await sleep(50);

    writeManifest('root-2');
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1), 3000);
    writeManifest('root-3');
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2), 3000);
  });

  test('ignores a rewrite with the same content', async () => {
    const onChange = vi.fn();
    watcher = watchDoltManifest(manifest_path, onChange, {
      debounce_ms: 10,
      cooldown_ms: 0
    });
    await sleep(50);

    writeManifest('root-1');
    await sleep(200);

    expect(onChange).not.toHaveBeenCalled();
  });
});
