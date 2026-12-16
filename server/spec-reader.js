import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const MAX_SPEC_BYTES = 2 * 1024 * 1024;

/**
 * Read a Markdown file that an issue points to.
 *
 * The path is looked up from the workspace root first, then from the folder of
 * each repo. Only `.md` files inside the workspace root are readable. This is
 * checked on the real path, so a symlink cannot lead out of the workspace.
 *
 * @param {string} root_dir - Workspace root.
 * @param {string} spec_path - Path as written in the issue.
 * @param {string[]} repos - Folder names of the repos the issue belongs to.
 * @returns {Promise<{ path: string, content: string } | null>} `path` is relative to the root; null when there is no such readable file.
 */
export async function readSpec(root_dir, spec_path, repos) {
  const real_root = await fs.realpath(root_dir);
  const base_dirs = [
    real_root,
    ...repos.map((repo) => path.join(real_root, repo))
  ];
  for (const base_dir of base_dirs) {
    const file_path = path.resolve(
      base_dir,
      spec_path.replace(/^~(?=\/)/, os.homedir())
    );
    if (!isSpecInside(real_root, file_path)) {
      continue;
    }
    const real_path = await realFilePath(file_path);
    if (!real_path || !isSpecInside(real_root, real_path)) {
      continue;
    }
    return {
      path: path.relative(real_root, file_path),
      content: await fs.readFile(real_path, 'utf8')
    };
  }
  return null;
}

/**
 * @param {string} root
 * @param {string} file_path
 * @returns {boolean}
 */
function isSpecInside(root, file_path) {
  return (
    file_path.startsWith(root + path.sep) &&
    path.extname(file_path).toLowerCase() === '.md'
  );
}

/**
 * @param {string} file_path
 * @returns {Promise<string | null>} Null when it is missing, not a file, or too large.
 */
async function realFilePath(file_path) {
  try {
    const real_path = await fs.realpath(file_path);
    const stats = await fs.stat(real_path);
    return stats.isFile() && stats.size <= MAX_SPEC_BYTES ? real_path : null;
  } catch {
    return null;
  }
}
