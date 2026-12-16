import { execFile } from 'node:child_process';
import { getBdBin } from './bd.js';

/** The bd release line this UI is tested with. */
const SUPPORTED = '1.1';

/**
 * Check the installed `bd` and describe the problem, if there is one.
 *
 * @returns {Promise<string | null>}
 */
export function checkBdVersion() {
  const bin = getBdBin();
  return new Promise((resolve) => {
    execFile(bin, ['--version'], { timeout: 10000 }, (err, stdout) => {
      resolve(describeBdProblem(err ? null : stdout, bin));
    });
  });
}

/**
 * @param {string | null} output - Output of `bd --version`, null when it failed.
 * @param {string} bin
 * @returns {string | null}
 */
export function describeBdProblem(output, bin) {
  if (output === null) {
    return `Cannot run "${bin}". Install beads, or set BD_BIN to the path of the bd command.`;
  }
  const version = /\d+\.\d+\.\d+/.exec(output)?.[0];
  if (version?.startsWith(`${SUPPORTED}.`)) {
    return null;
  }
  return `This UI is tested with bd ${SUPPORTED}.x, but bd ${version || 'of an unknown version'} is installed. Some screens may be empty or wrong.`;
}
