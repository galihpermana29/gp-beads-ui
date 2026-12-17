import fs from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { resolveAttachmentsDir } from '../attachments.js';
import { runBdJson } from '../bd.js';
import {
  detectImageType,
  getWorkspaceName,
  saveIssueFile,
  toImageMarkdown
} from '../issue-images.js';
import { appendText, bd, findWorkspaceDir, readIssue } from './attach.js';

const REQUEST_TIMEOUT_MS = 60_000;

/**
 * @typedef {{ gid: string, name: string, download_url?: string | null }} AsanaAttachment
 * @typedef {{ gid: string, name: string, notes?: string, permalink_url?: string, attachments?: AsanaAttachment[] }} AsanaTask
 */

/**
 * `bdui import-asana <task>`: create an issue from an Asana task, with its
 * images in the description. The task is an id or a URL, or a JSON file for
 * an agent that already read it through another tool.
 *
 * Running it again adds the images that are missing and creates nothing twice.
 *
 * @param {string[]} args
 * @param {Record<string, string | undefined>} [env]
 * @returns {Promise<number>}
 */
export async function handleImportAsana(args, env = process.env) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      json: { type: 'string' },
      parent: { type: 'string' },
      labels: { type: 'string' },
      priority: { type: 'string' }
    }
  });
  const gid = positionals[0] ? findTaskId(positionals[0]) : null;
  if (!gid && !values.json) {
    console.error(
      'Usage: bdui import-asana <task id or URL> | --json <file> [--parent <issue>] [--labels a,b] [--priority 0-4]'
    );
    return 1;
  }
  const workspace_dir = findWorkspaceDir();
  /** @type {AsanaTask} */
  const task = values.json
    ? JSON.parse(await fs.readFile(values.json, 'utf8'))
    : await fetchTask(String(gid), env);
  if (!/^\d+$/.test(String(task.gid)) || !task.name) {
    throw new Error('This is not an Asana task: it needs `gid` and `name`');
  }

  const external_ref = `asana-${task.gid}`;
  const issue_id =
    (await findImportedIssue(workspace_dir, external_ref)) ??
    (await createIssue(workspace_dir, task, external_ref, values));
  const { description = '' } = await readIssue(workspace_dir, issue_id);

  /** @type {string[]} */
  const images = [];
  /** @type {string[]} */
  const problems = [];
  for (const attachment of task.attachments ?? []) {
    if (
      !attachment.download_url ||
      description.includes(`/asana/${attachment.gid}-`)
    ) {
      continue;
    }
    try {
      const data = await download(attachment.download_url);
      if (!detectImageType(data)) {
        console.log(`Skipped ${attachment.name}: not an image`);
        continue;
      }
      const url = await saveIssueFile({
        attachments_dir: resolveAttachmentsDir(workspace_dir),
        workspace_name: getWorkspaceName(workspace_dir),
        issue_id,
        source: 'asana',
        name: attachment.name,
        id: String(attachment.gid).replace(/\D/g, ''),
        data
      });
      images.push(toImageMarkdown(attachment.name, url));
    } catch (err) {
      problems.push(
        `${attachment.name}: ${/** @type {Error} */ (err).message}`
      );
    }
  }
  if (images.length > 0) {
    await appendText(
      workspace_dir,
      issue_id,
      'description',
      images.join('\n\n')
    );
  }
  console.log(`${issue_id}: ${images.length} image(s) added`);
  for (const problem of problems) {
    console.error(`Not imported, run this again to retry: ${problem}`);
  }
  return problems.length > 0 ? 1 : 0;
}

/**
 * The last number in an Asana URL that is not a view is the task.
 *
 * @param {string} task - Id or URL.
 * @returns {string | null}
 */
export function findTaskId(task) {
  if (/^\d+$/.test(task)) {
    return task;
  }
  const path = URL.canParse(task) ? new URL(task).pathname : '';
  return (
    /\/task\/(\d+)/.exec(path)?.[1] ??
    /^\/0\/\d+\/(\d+)/.exec(path)?.[1] ??
    null
  );
}

/**
 * @param {string} workspace_dir
 * @param {string} external_ref
 * @returns {Promise<string | null>}
 */
async function findImportedIssue(workspace_dir, external_ref) {
  const result = await runBdJson(['list', '--all', '--limit', '0', '--json'], {
    cwd: workspace_dir
  });
  if (!Array.isArray(result.stdoutJson)) {
    throw new Error(`bd list failed: ${result.stderr ?? ''}`);
  }
  return (
    result.stdoutJson.find((issue) => issue.external_ref === external_ref)
      ?.id ?? null
  );
}

/**
 * @param {string} workspace_dir
 * @param {AsanaTask} task
 * @param {string} external_ref
 * @param {{ parent?: string, labels?: string, priority?: string }} options
 */
async function createIssue(workspace_dir, task, external_ref, options) {
  const description = [task.notes?.trim(), task.permalink_url]
    .filter(Boolean)
    .join('\n\n');
  return bd(workspace_dir, [
    'create',
    // Not as an argument of its own, because a name can start with a dash.
    `--title=${task.name}`,
    '--silent',
    '--external-ref',
    external_ref,
    '--description',
    description,
    ...(options.parent ? ['--parent', options.parent] : []),
    ...(options.labels ? ['--labels', options.labels] : []),
    ...(options.priority ? ['--priority', options.priority] : [])
  ]);
}

/**
 * @param {string} gid
 * @param {Record<string, string | undefined>} env
 * @returns {Promise<AsanaTask>}
 */
async function fetchTask(gid, env) {
  const token = env.ASANA_ACCESS_TOKEN;
  if (!token) {
    throw new Error('Set ASANA_ACCESS_TOKEN, or pass the task with --json');
  }
  const base = env.ASANA_API_URL ?? 'https://app.asana.com/api/1.0';
  /**
   * @param {string} request_path
   */
  const get = async (request_path) => {
    const response = await fetch(`${base}${request_path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    if (!response.ok) {
      throw new Error(`Asana answered ${response.status} for task ${gid}`);
    }
    return /** @type {any} */ (await response.json()).data;
  };
  const task = await get(`/tasks/${gid}?opt_fields=name,notes,permalink_url`);
  const attachments = await get(
    `/attachments?parent=${gid}&limit=100&opt_fields=name,download_url`
  );
  return { ...task, attachments };
}

/**
 * The URL is already signed, so it gets no token.
 *
 * @param {string} url
 * @returns {Promise<Buffer>}
 */
async function download(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!response.ok) {
    throw new Error(`download answered ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}
