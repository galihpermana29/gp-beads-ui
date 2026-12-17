import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { findDoltManifest } from './dolt-watcher.js';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/**
 * @typedef {'asana' | 'e2e' | 'ui'} ImageSource
 */

/**
 * Find out from the content what kind of image this is. SVG is left out,
 * because it can contain scripts.
 *
 * @param {Buffer} data
 * @returns {'avif' | 'gif' | 'jpg' | 'png' | 'webp' | null}
 */
export function detectImageType(data) {
  const ascii = data.toString('latin1', 0, 12);
  if (ascii.startsWith('\x89PNG\r\n\x1a\n')) {
    return 'png';
  }
  if (ascii.startsWith('\xff\xd8\xff')) {
    return 'jpg';
  }
  if (ascii.startsWith('GIF87a') || ascii.startsWith('GIF89a')) {
    return 'gif';
  }
  if (ascii.startsWith('RIFF') && ascii.slice(8) === 'WEBP') {
    return 'webp';
  }
  if (ascii.slice(4) === 'ftypavif') {
    return 'avif';
  }
  return null;
}

/**
 * Name of the workspace in image paths: its database, which is also the prefix
 * of its issues.
 *
 * @param {string} workspace_dir
 */
export function getWorkspaceName(workspace_dir) {
  const manifest_path = findDoltManifest(path.join(workspace_dir, '.beads'));
  if (!manifest_path) {
    throw new Error(`No embedded Dolt database in ${workspace_dir}`);
  }
  return path.basename(path.resolve(manifest_path, '../../..'));
}

/**
 * Save a file for an issue and return the path to use in Markdown. The name is
 * unique, so files from two computers never overwrite each other.
 *
 * @param {{ attachments_dir: string, workspace_name: string, issue_id: string, source: ImageSource, name: string, id?: string, data: Buffer }} options
 * @returns {Promise<string>}
 */
export async function saveIssueFile(options) {
  const { attachments_dir, workspace_name, issue_id, source, data } = options;
  // It becomes a folder name.
  if (!/^\w[\w-]*(\.\d+)*$/.test(issue_id)) {
    throw new Error(`Invalid issue id: ${issue_id}`);
  }
  const file_name = `${options.id ?? createFileId()}-${toFileName(options.name)}`;
  const folder = path.join(attachments_dir, workspace_name, issue_id, source);
  await fs.mkdir(folder, { recursive: true });
  // The sync skips names that start with a dot, so it never sends half a file.
  const new_path = path.join(folder, `.${file_name}`);
  await fs.writeFile(new_path, data);
  await fs.rename(new_path, path.join(folder, file_name));
  return `/attachments/${workspace_name}/${issue_id}/${source}/${file_name}`;
}

/**
 * @param {string} name
 * @param {string} url
 */
export function toImageMarkdown(name, url) {
  const label = path
    .parse(name)
    .name.replace(/[[\]\\\r\n]/g, ' ')
    .trim();
  return `![${label || 'image'}](${url})`;
}

/**
 * Sorts by time, and is unique on both computers.
 */
function createFileId() {
  const time = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  return `${time}-${crypto.randomBytes(3).toString('hex')}`;
}

/**
 * @param {string} name
 */
function toFileName(name) {
  const { name: base, ext } = path.parse(path.basename(name));
  const slug = base
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'image'}${ext.toLowerCase().replace(/[^a-z0-9.]/g, '')}`;
}
