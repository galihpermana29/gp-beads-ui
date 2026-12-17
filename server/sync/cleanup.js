import fs from 'node:fs/promises';
import path from 'node:path';

export const MAX_AGE_DAYS = 30;
const MAX_AGE_MS = MAX_AGE_DAYS * 24 * 60 * 60_000;
/** Videos and traces of e2e runs. Screenshots are kept. */
export const EXPIRING_EXTENSIONS = new Set(['.mov', '.mp4', '.webm', '.zip']);

/**
 * Delete videos and traces of e2e runs after 30 days. Both computers do this
 * with the same rule, because the sync never deletes on the other side.
 *
 * @param {string} workspace_dir - Attachments of one workspace.
 * @param {number} [now]
 * @returns {Promise<string[]>} Deleted files.
 */
export async function deleteExpiredFiles(workspace_dir, now = Date.now()) {
  /** @type {string[]} */
  const deleted = [];
  for (const issue of await listDir(workspace_dir)) {
    const e2e_dir = path.join(workspace_dir, issue, 'e2e');
    for (const name of await listDir(e2e_dir)) {
      const file_path = path.join(e2e_dir, name);
      if (!EXPIRING_EXTENSIONS.has(path.extname(name).toLowerCase())) {
        continue;
      }
      const stat = await fs.lstat(file_path);
      if (stat.isFile() && now - stat.mtimeMs > MAX_AGE_MS) {
        await fs.rm(file_path);
        deleted.push(file_path);
      }
    }
  }
  return deleted;
}

/**
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
async function listDir(dir) {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}
