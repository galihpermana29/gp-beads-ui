import { showToast } from './toast.js';

const IMAGE_TYPES = [
  'image/avif',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp'
];
const MAX_BYTES = 10 * 1024 * 1024;

/**
 * A text that is being edited. `insert` puts text at the cursor, `replace`
 * changes text that is still somewhere in it, and `onBusy` says whether any
 * upload for this `key` is running.
 *
 * @typedef {{ key: object, insert: (text: string) => void, replace: (from: string, to: string) => void, onBusy: (is_busy: boolean) => void }} TextTarget
 */

let upload_count = 0;
/** @type {WeakMap<object, number>} */
const running_uploads = new WeakMap();

/**
 * Upload images and put them in the text. Each one is a placeholder until its
 * upload is done, so typing can continue.
 *
 * @param {Iterable<File>} files
 * @param {string} issue_id - Empty for an issue that does not exist yet.
 * @param {TextTarget} target
 */
export async function uploadImages(files, issue_id, target) {
  const images = [...files].filter(isUsable);
  if (images.length === 0) {
    return;
  }
  const uploads = images.map((file) => {
    upload_count += 1;
    return { file, placeholder: `![Uploading image ${upload_count}…]()` };
  });
  target.insert(uploads.map(({ placeholder }) => placeholder).join('\n'));
  running_uploads.set(target.key, (running_uploads.get(target.key) ?? 0) + 1);
  target.onBusy(true);
  try {
    await Promise.all(
      uploads.map(async ({ file, placeholder }) => {
        try {
          target.replace(placeholder, await upload(file, issue_id));
        } catch (err) {
          target.replace(placeholder, '');
          const reason = /** @type {Error} */ (err).message;
          showToast(`${file.name} was not added: ${reason}`, 'error', 6000);
        }
      })
    );
  } finally {
    const running = (running_uploads.get(target.key) ?? 1) - 1;
    running_uploads.set(target.key, running);
    target.onBusy(running > 0);
  }
}

/**
 * Images that were pasted or dropped. Null when there are none, so the browser
 * handles the event as usual.
 *
 * @param {DataTransfer | null} data
 * @returns {File[] | null}
 */
export function getImageFiles(data) {
  const files = Array.from(data?.files ?? []).filter((file) =>
    file.type.startsWith('image/')
  );
  return files.length > 0 ? files : null;
}

/**
 * Accept files that are dragged over a text field. Without this the browser
 * opens the dropped image instead.
 *
 * @param {DragEvent} ev
 */
export function acceptFileDrag(ev) {
  if (ev.dataTransfer?.types.includes('Files')) {
    ev.preventDefault();
  }
}

/**
 * Let the user pick images.
 *
 * @param {(files: File[]) => void} onPick
 */
export function pickImages(onPick) {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = IMAGE_TYPES.join(',');
  input.addEventListener('change', () => onPick(Array.from(input.files ?? [])));
  input.click();
}

/**
 * Put text on a line of its own at the cursor.
 *
 * @param {string} text
 * @param {number} cursor
 * @param {string} insertion
 * @returns {{ text: string, cursor: number }}
 */
export function insertBlock(text, cursor, insertion) {
  const before = text.slice(0, cursor);
  const after = text.slice(cursor);
  const block =
    (before === '' || before.endsWith('\n') ? '' : '\n') +
    insertion +
    (after.startsWith('\n') ? '' : '\n');
  return { text: before + block + after, cursor: cursor + block.length };
}

/**
 * Replace text that is somewhere before or after the cursor, and keep the
 * cursor where the user is typing.
 *
 * @param {string} text
 * @param {number} cursor
 * @param {string} from
 * @param {string} to
 * @returns {{ text: string, cursor: number }}
 */
export function replaceKeepingCursor(text, cursor, from, to) {
  const start = text.indexOf(from);
  if (start === -1) {
    return { text, cursor };
  }
  return {
    text: text.replace(from, () => to),
    cursor: cursor > start ? cursor + to.length - from.length : cursor
  };
}

/**
 * @param {File} file
 */
function isUsable(file) {
  if (!IMAGE_TYPES.includes(file.type)) {
    showToast(`${file.name} is not an image that can be shown`, 'error', 6000);
    return false;
  }
  if (file.size > MAX_BYTES) {
    showToast(`${file.name} is larger than 10 MB`, 'error', 6000);
    return false;
  }
  return true;
}

/**
 * @param {File} file
 * @param {string} issue_id
 * @returns {Promise<string>} Markdown that shows the image.
 */
async function upload(file, issue_id) {
  const query = new URLSearchParams({ issue: issue_id, name: file.name });
  const response = await fetch(`/api/images?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': file.type },
    body: file
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.markdown) {
    throw new Error(result?.error ?? `the server answered ${response.status}`);
  }
  return result.markdown;
}
