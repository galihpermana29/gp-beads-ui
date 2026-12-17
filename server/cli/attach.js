/**
 * @import { ImageSource } from '../issue-images.js'
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { resolveAttachmentsDir } from '../attachments.js';
import { runBd, runBdJson } from '../bd.js';
import { findNearestBeadsMetadata } from '../db.js';
import {
  detectImageType,
  getWorkspaceName,
  saveIssueFile,
  toImageMarkdown
} from '../issue-images.js';
import { EXPIRING_EXTENSIONS, MAX_AGE_DAYS } from '../sync/cleanup.js';

/**
 * `bdui attach <issue> <file>...`: copy files to the folder of an issue and
 * show them in its description, or in its notes for an e2e run.
 *
 * @param {string[]} args
 * @returns {Promise<number>}
 */
export async function handleAttach(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      source: { type: 'string', default: 'e2e' },
      to: { type: 'string' }
    }
  });
  const [issue_id, ...files] = positionals;
  const { source } = values;
  const field = values.to ?? (source === 'e2e' ? 'notes' : 'description');
  if (
    !issue_id ||
    files.length === 0 ||
    !['asana', 'e2e', 'ui'].includes(source) ||
    !['description', 'notes'].includes(field)
  ) {
    console.error(
      'Usage: bdui attach <issue> <file>... [--source e2e|asana|ui] [--to notes|description]'
    );
    return 1;
  }
  const workspace_dir = findWorkspaceDir();
  // Before anything is copied, so a typo leaves no files behind.
  await readIssue(workspace_dir, issue_id);
  const contents = await Promise.all(files.map((file) => fs.readFile(file)));
  files.forEach((file, index) => {
    const is_e2e_file =
      source === 'e2e' &&
      EXPIRING_EXTENSIONS.has(path.extname(file).toLowerCase());
    if (!is_e2e_file && !detectImageType(contents[index])) {
      throw new Error(`${file} is not an image that the UI can show`);
    }
  });

  /** @type {string[]} */
  const lines = [];
  for (const [index, file] of files.entries()) {
    const name = path.basename(file);
    const url = await saveIssueFile({
      attachments_dir: resolveAttachmentsDir(workspace_dir),
      workspace_name: getWorkspaceName(workspace_dir),
      issue_id,
      source: /** @type {ImageSource} */ (source),
      name,
      data: contents[index]
    });
    lines.push(
      detectImageType(contents[index])
        ? toImageMarkdown(name, url)
        : `${name}: \`${url.slice(1)}\` (deleted after ${MAX_AGE_DAYS} days)`
    );
  }
  await appendText(workspace_dir, issue_id, field, lines.join('\n\n'));
  console.log(lines.join('\n'));
  return 0;
}

/**
 * Folder of the workspace that the current folder is in.
 */
export function findWorkspaceDir() {
  const metadata_path = findNearestBeadsMetadata(process.cwd());
  if (!metadata_path) {
    throw new Error('No beads workspace in this folder');
  }
  return path.dirname(path.dirname(metadata_path));
}

/**
 * @param {string} workspace_dir
 * @param {string} issue_id
 * @returns {Promise<{ id: string, description?: string, external_ref?: string }>}
 */
export async function readIssue(workspace_dir, issue_id) {
  const result = await runBdJson(['show', issue_id, '--json'], {
    cwd: workspace_dir
  });
  const [issue] = /** @type {any[]} */ (result.stdoutJson ?? []);
  if (!issue) {
    throw new Error(`Issue ${issue_id} not found. ${result.stderr ?? ''}`);
  }
  return issue;
}

/**
 * @param {string} workspace_dir
 * @param {string} issue_id
 * @param {string} field - `notes` or `description`.
 * @param {string} text
 */
export async function appendText(workspace_dir, issue_id, field, text) {
  if (field === 'notes') {
    await bd(workspace_dir, ['update', issue_id, '--append-notes', text]);
    return;
  }
  const { description } = await readIssue(workspace_dir, issue_id);
  const new_text = description ? `${description.trimEnd()}\n\n${text}` : text;
  await bd(workspace_dir, ['update', issue_id, '--description', new_text]);
}

/**
 * @param {string} workspace_dir
 * @param {string[]} args
 * @returns {Promise<string>}
 */
export async function bd(workspace_dir, args) {
  const result = await runBd(args, { cwd: workspace_dir });
  if (result.code !== 0) {
    throw new Error(`bd ${args[0]} failed: ${result.stderr.trim()}`);
  }
  return result.stdout.trim();
}
