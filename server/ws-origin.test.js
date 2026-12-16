import { describe, expect, test } from 'vitest';
import { isAllowedOrigin } from './ws-origin.js';

/**
 * @param {string | undefined} origin
 * @param {string} host
 * @param {boolean} [is_loopback]
 */
function isAllowed(origin, host, is_loopback = true) {
  return isAllowedOrigin({ headers: { origin, host } }, is_loopback);
}

describe('server/ws-origin', () => {
  test('accepts the UI itself and clients that are not a browser', () => {
    expect(isAllowed('http://127.0.0.1:3000', '127.0.0.1:3000')).toBe(true);
    expect(isAllowed('http://localhost:3000', 'localhost:3000')).toBe(true);
    expect(isAllowed(undefined, '127.0.0.1:3000')).toBe(true);
  });

  test('rejects other pages', () => {
    expect(isAllowed('https://evil.example', '127.0.0.1:3000')).toBe(false);
    expect(isAllowed('http://localhost:5173', 'localhost:3000')).toBe(false);
    expect(isAllowed('null', '127.0.0.1:3000')).toBe(false);
  });

  test('rejects a foreign name that points at this computer', () => {
    expect(isAllowed('http://evil.example:3000', 'evil.example:3000')).toBe(
      false
    );
  });

  test('accepts the own name of a server on the network', () => {
    expect(isAllowed('http://mac.lan:3000', 'mac.lan:3000', false)).toBe(true);
  });
});
