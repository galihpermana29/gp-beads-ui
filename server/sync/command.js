import { spawn } from 'node:child_process';

/**
 * @typedef {{ code: number, stdout: string, stderr: string, timed_out: boolean }} CommandResult
 * @typedef {{ cwd?: string, env?: Record<string, string | undefined>, input?: string, timeout_ms: number }} CommandOptions
 */

/**
 * A command that failed. `output` has everything it printed.
 */
export class CommandError extends Error {
  /**
   * @param {string} command
   * @param {CommandResult} result
   */
  constructor(command, result) {
    const output = `${result.stdout}\n${result.stderr}`.trim();
    super(
      result.timed_out
        ? `${command} timed out`
        : `${command} failed (${result.code}): ${output.slice(-600)}`
    );
    this.output = output;
    this.timed_out = result.timed_out;
  }
}

/**
 * Run a command without a shell. It always ends: after `timeout_ms` the whole
 * process group is stopped, so a hanging `ssh` under `git` stops as well.
 *
 * @param {string} bin
 * @param {string[]} args
 * @param {CommandOptions} options
 * @returns {Promise<CommandResult>}
 */
export function tryCommand(bin, args, options) {
  return new Promise((resolve) => {
    const child = spawn(bin, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    let timed_out = false;

    /**
     * @param {NodeJS.Signals} signal
     */
    const stop = (signal) => {
      try {
        process.kill(-Number(child.pid), signal);
      } catch {
        // It ended in the meantime.
      }
    };
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let kill_timer;
    const timer = setTimeout(() => {
      timed_out = true;
      stop('SIGTERM');
      kill_timer = setTimeout(() => stop('SIGKILL'), 3000);
    }, options.timeout_ms);

    /**
     * @param {number} code
     */
    const finish = (code) => {
      clearTimeout(timer);
      clearTimeout(kill_timer);
      resolve({ code, stdout, stderr, timed_out });
    };

    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      stderr += chunk;
    });
    child.stdin.on('error', () => {
      // The command ended before it read all input.
    });
    child.stdin.end(options.input ?? '');
    child.on('error', (err) => {
      stderr += err.message;
      finish(127);
    });
    child.on('close', (code) => finish(timed_out ? 124 : (code ?? 1)));
  });
}

/**
 * Like `tryCommand`, but a failure throws.
 *
 * @param {string} bin
 * @param {string[]} args
 * @param {CommandOptions} options
 * @returns {Promise<string>} What the command printed to stdout.
 */
export async function runCommand(bin, args, options) {
  const result = await tryCommand(bin, args, options);
  if (result.code !== 0) {
    throw new CommandError(`${bin} ${args[0]}`, result);
  }
  return result.stdout;
}
