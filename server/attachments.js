/**
 * @import { Request, Response } from 'express'
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { findNearestBeadsMetadata } from './db.js';

const IMAGE_EXTENSIONS = new Set([
  '.avif',
  '.gif',
  '.jpeg',
  '.jpg',
  '.png',
  '.svg',
  '.webp'
]);

/**
 * Folder with the images that issues show. By default it is next to the
 * workspace, so all workspaces in one parent folder share it and no repo
 * contains it.
 *
 * @param {string} root_dir - Directory from which the server was started.
 * @param {Record<string, string | undefined>} [env]
 */
export function resolveAttachmentsDir(root_dir, env = process.env) {
  if (env.BDUI_ATTACHMENTS_DIR) {
    return path.resolve(root_dir, env.BDUI_ATTACHMENTS_DIR);
  }
  const metadata_path = findNearestBeadsMetadata(root_dir);
  const workspace_dir = metadata_path
    ? path.dirname(path.dirname(metadata_path))
    : root_dir;
  return path.join(path.dirname(workspace_dir), 'attachments');
}

/**
 * Create the handler for `/attachments/*file_path`. It only serves images.
 *
 * @param {{ root_dir: string }} config
 */
export function createAttachmentsHandler({ root_dir }) {
  const attachments_dir = resolveAttachmentsDir(root_dir);

  /**
   * @param {Request} req
   * @param {Response} res
   */
  return async (req, res) => {
    const segments = /** @type {string[]} */ (
      /** @type {unknown} */ (req.params.file_path)
    );
    const real_path = await findImage(attachments_dir, segments.join('/'));
    if (!real_path) {
      res.status(404).type('text/plain').send('Image not found');
      return;
    }
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      // An SVG can contain scripts, which run when it is opened on its own.
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    });
    res.sendFile(real_path, { dotfiles: 'allow' });
  };
}

/**
 * Find an image inside the folder. This is checked on the real path, so a
 * symlink cannot lead out of it.
 *
 * @param {string} attachments_dir
 * @param {string} file_path - Path relative to the folder.
 * @returns {Promise<string | null>} Null when there is no such image.
 */
async function findImage(attachments_dir, file_path) {
  try {
    const real_root = await fs.realpath(attachments_dir);
    const real_path = await fs.realpath(path.join(real_root, file_path));
    const is_image =
      real_path.startsWith(real_root + path.sep) &&
      IMAGE_EXTENSIONS.has(path.extname(real_path).toLowerCase()) &&
      (await fs.stat(real_path)).isFile();
    return is_image ? real_path : null;
  } catch {
    return null;
  }
}
