/**
 * @import { Express, Request, Response } from 'express'
 */
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  getLockedWorkspaces,
  isAllowedHost,
  isLoopbackHost,
  requireSameOrigin
} from './access.js';
import { createAttachmentsHandler } from './attachments.js';
import { createImageUploadHandlers } from './image-upload.js';
import {
  getAvailableWorkspaces,
  registerWorkspace
} from './registry-watcher.js';
import { getWorkspaceSyncStatus } from './sync/status.js';
import { getCurrentWorkspaceDir } from './ws.js';

/**
 * Create and configure the Express application.
 *
 * @param {{ host: string, port: number, app_dir: string, root_dir: string }} config - Server configuration.
 * @returns {Express} Configured Express app instance.
 */
export function createApp(config) {
  const app = express();

  // Basic hardening and config
  app.disable('x-powered-by');

  // Health endpoint
  /**
   * @param {Request} _req
   * @param {Response} res
   */
  app.get('/healthz', (_req, res) => {
    res.type('application/json');
    res.status(200).send({ ok: true });
  });

  const is_loopback = isLoopbackHost(config.host);
  app.use((req, res, next) => {
    if (!isAllowedHost(req.hostname, is_loopback)) {
      res.status(403).type('text/plain').send('Forbidden');
      return;
    }
    next();
  });

  const getWorkspaceDir = () => getCurrentWorkspaceDir() ?? config.root_dir;

  // Before the JSON parser, because the body is the image itself.
  app.post(
    '/api/images',
    requireSameOrigin,
    ...createImageUploadHandlers({
      root_dir: config.root_dir,
      getWorkspaceDir
    })
  );

  // When this workspace was last in sync with the other computer
  app.get('/api/sync-status', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, sync: getWorkspaceSyncStatus(getWorkspaceDir()) });
  });

  // Enable JSON body parsing for API endpoints
  app.use(express.json());

  // Register workspace endpoint - allows CLI to register workspaces dynamically
  // when the server is already running
  /**
   * @param {Request} req
   * @param {Response} res
   */
  app.post('/api/register-workspace', requireSameOrigin, (req, res) => {
    if (getLockedWorkspaces()) {
      res.status(403).json({ ok: false, error: 'Workspaces are locked' });
      return;
    }
    const { path: workspace_path, database } = req.body || {};
    if (!workspace_path || typeof workspace_path !== 'string') {
      res.status(400).json({ ok: false, error: 'Missing or invalid path' });
      return;
    }
    if (!database || typeof database !== 'string') {
      res.status(400).json({ ok: false, error: 'Missing or invalid database' });
      return;
    }
    registerWorkspace({ path: workspace_path, database });
    res.status(200).json({ ok: true, registered: workspace_path });
  });

  // List all known workspaces (file-based registry + in-memory)
  app.get('/api/workspaces', (_req, res) => {
    const workspaces = getAvailableWorkspaces();
    res.status(200).json({ ok: true, workspaces });
  });

  // Images that issues show
  app.get('/attachments/*file_path', createAttachmentsHandler(config));

  if (
    !fs.statSync(path.resolve(config.app_dir, 'main.bundle.js'), {
      throwIfNoEntry: false
    })
  ) {
    /**
     * On-demand bundle for the browser using esbuild.
     *
     * @param {Request} _req
     * @param {Response} res
     */
    app.get('/main.bundle.js', async (_req, res) => {
      try {
        const esbuild = await import('esbuild');
        const entry = path.join(config.app_dir, 'main.js');
        const result = await esbuild.build({
          entryPoints: [entry],
          bundle: true,
          format: 'esm',
          platform: 'browser',
          target: 'es2020',
          sourcemap: 'inline',
          minify: false,
          write: false
        });
        const out = result.outputFiles && result.outputFiles[0];
        if (!out) {
          res.status(500).type('text/plain').send('Bundle failed: no output');
          return;
        }
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(out.text);
      } catch (err) {
        res
          .status(500)
          .type('text/plain')
          .send('Bundle error: ' + (err && /** @type {any} */ (err).message));
      }
    });
  }

  // Static assets from /app
  app.use(express.static(config.app_dir));

  // Root serves index.html explicitly (even if static would catch it)
  /**
   * @param {Request} _req
   * @param {Response} res
   */
  app.get('/', (_req, res) => {
    const index_path = path.join(config.app_dir, 'index.html');
    res.sendFile(index_path);
  });

  return app;
}
