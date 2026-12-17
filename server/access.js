/**
 * @import { NextFunction, Request, Response } from 'express'
 */
import path from 'node:path';
import { resolveWorkspaceDatabase } from './db.js';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * @param {string} hostname
 * @returns {boolean}
 */
export function isLoopbackHost(hostname) {
  return LOOPBACK_HOSTS.has(hostname);
}

/**
 * Host names under which a reverse proxy serves this UI. When this is set, all
 * other names are refused, whatever address the server listens on.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {Set<string> | null} Null when nothing is configured.
 */
export function getAllowedHosts(env = process.env) {
  const hosts = (env.BDUI_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  return hosts.length > 0 ? new Set(hosts) : null;
}

/**
 * Check the name in the address bar. Otherwise a web page could point its own
 * domain name at this server and use it as if it were its own.
 *
 * @param {string} hostname - Without the port.
 * @param {boolean} is_loopback - Whether the server only listens on this computer.
 * @param {Record<string, string | undefined>} [env]
 */
export function isAllowedHost(hostname, is_loopback, env = process.env) {
  const allowed_hosts = getAllowedHosts(env);
  if (isLoopbackHost(hostname) || allowed_hosts?.has(hostname.toLowerCase())) {
    return true;
  }
  return !allowed_hosts && !is_loopback;
}

/**
 * The only workspaces that this server opens, or null when any is fine.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {string[] | null}
 */
export function getLockedWorkspaces(env = process.env) {
  const workspaces = (env.BDUI_WORKSPACES ?? '')
    .split(path.delimiter)
    .filter(Boolean)
    .map((workspace) => path.resolve(workspace));
  return workspaces.length > 0 ? workspaces : null;
}

/**
 * The locked workspaces, for the workspace picker.
 *
 * @param {string[]} workspaces
 */
export function describeWorkspaces(workspaces) {
  return workspaces.map((workspace) => ({
    path: workspace,
    database: resolveWorkspaceDatabase({ cwd: workspace }).path,
    pid: process.pid,
    version: ''
  }));
}

/**
 * Refuse a request that another web page made. Browsers always send `Origin`
 * with a POST request, and pages cannot change it.
 *
 * @param {Request} req
 * @param {Response} res
 * @param {NextFunction} next
 */
export function requireSameOrigin(req, res, next) {
  const { origin, host } = req.headers;
  if (
    origin !== undefined &&
    !(URL.canParse(origin) && new URL(origin).host === host)
  ) {
    res.status(403).json({ ok: false, error: 'Forbidden' });
    return;
  }
  next();
}
