/**
 * @import { IncomingMessage } from 'node:http'
 */

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Check that a WebSocket connection was opened by this UI and not by another
 * web page in the same browser. Browsers always send the `Origin` header and
 * pages cannot change it; clients that are not a browser send none.
 *
 * A server that only listens on this computer also requires a local host name.
 * Otherwise a page could point its own domain name at 127.0.0.1.
 *
 * @param {Pick<IncomingMessage, 'headers'>} request
 * @param {boolean} is_loopback - Whether the server only listens on this computer.
 * @returns {boolean}
 */
export function isAllowedOrigin(request, is_loopback) {
  const { origin, host } = request.headers;
  if (origin === undefined) {
    return true;
  }
  try {
    const url = new URL(origin);
    return (
      url.host === host && (!is_loopback || LOOPBACK_HOSTS.has(url.hostname))
    );
  } catch {
    return false;
  }
}

/**
 * @param {string | import('node:net').AddressInfo | null} address
 * @returns {boolean}
 */
export function isLoopbackAddress(address) {
  return (
    typeof address === 'object' &&
    address !== null &&
    (address.address.startsWith('127.') || address.address === '::1')
  );
}
