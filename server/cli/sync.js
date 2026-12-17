import { parseArgs } from 'node:util';
import { getSyncConfigPath, readSyncConfig } from '../sync/config.js';
import { runSync, runSyncLoop } from '../sync/run.js';

/**
 * `bdui sync`: exchange databases and images with the other computer.
 *
 * @param {string[]} args
 * @returns {Promise<number>}
 */
export async function handleSync(args) {
  const { values } = parseArgs({
    args,
    options: {
      config: { type: 'string', default: getSyncConfigPath() },
      loop: { type: 'boolean', default: false }
    }
  });
  const config = readSyncConfig(values.config);
  if (values.loop) {
    const abort = new AbortController();
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.once(signal, () => abort.abort());
    }
    await runSyncLoop(config, abort.signal);
    return 0;
  }
  return (await runSync(config)).is_ok ? 0 : 1;
}
