import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { readSpec } from './spec-reader.js';

/** @type {string} */
let temp_dir;
/** @type {string} */
let root_dir;

/**
 * @param {string} relative_path
 * @param {string} content
 */
function write(relative_path, content) {
  const file_path = path.join(temp_dir, relative_path);
  fs.mkdirSync(path.dirname(file_path), { recursive: true });
  fs.writeFileSync(file_path, content);
}

beforeEach(() => {
  temp_dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-spec-'))
  );
  root_dir = path.join(temp_dir, 'work');
  write('work/docs/a.md', 'root');
  write('work/web/docs/a.md', 'web');
  write('work/web/docs/b.md', 'web b');
  write('work/notes.txt', 'text');
  write('secret.md', 'secret');
  write('work-other/secret.md', 'secret');
});

afterEach(() => {
  fs.rmSync(temp_dir, { recursive: true, force: true });
});

describe('server/spec-reader', () => {
  test('looks in the root first, then in the repos', async () => {
    expect(await readSpec(root_dir, 'docs/a.md', ['web'])).toEqual({
      path: 'docs/a.md',
      content: 'root'
    });
    expect(await readSpec(root_dir, 'docs/b.md', ['api', 'web'])).toEqual({
      path: 'web/docs/b.md',
      content: 'web b'
    });
    expect(await readSpec(root_dir, 'docs/b.md', [])).toBeNull();
  });

  test('accepts an absolute path inside the root', async () => {
    const spec = await readSpec(root_dir, path.join(root_dir, 'docs/a.md'), []);
    expect(spec?.content).toBe('root');
  });

  test('rejects everything outside the root', async () => {
    expect(await readSpec(root_dir, '../secret.md', [])).toBeNull();
    expect(await readSpec(root_dir, '../work-other/secret.md', [])).toBeNull();
    expect(await readSpec(root_dir, 'secret.md', ['..'])).toBeNull();
    expect(
      await readSpec(root_dir, path.join(temp_dir, 'secret.md'), [])
    ).toBeNull();
  });

  test('rejects symlinks to another place or another file type', async () => {
    fs.symlinkSync(
      path.join(temp_dir, 'secret.md'),
      path.join(root_dir, 'out.md')
    );
    fs.symlinkSync(
      path.join(root_dir, 'notes.txt'),
      path.join(root_dir, 'text.md')
    );
    fs.symlinkSync(temp_dir, path.join(root_dir, 'up'));

    expect(await readSpec(root_dir, 'out.md', [])).toBeNull();
    expect(await readSpec(root_dir, 'text.md', [])).toBeNull();
    expect(await readSpec(root_dir, 'up/secret.md', [])).toBeNull();
  });

  test('rejects files that are not Markdown', async () => {
    expect(await readSpec(root_dir, 'notes.txt', [])).toBeNull();
    expect(await readSpec(root_dir, 'docs', [])).toBeNull();
  });
});
