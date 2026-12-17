/**
 * @import { NextFunction, Request, RequestHandler, Response } from 'express'
 */
import express from 'express';
import { resolveAttachmentsDir } from './attachments.js';
import {
  MAX_IMAGE_BYTES,
  detectImageType,
  getWorkspaceName,
  saveIssueFile,
  toImageMarkdown
} from './issue-images.js';

/** Folder for images of an issue that does not exist yet. */
const NEW_ISSUE = 'new-issue';

/**
 * Create the handlers for `POST /api/images?issue=<id>&name=<file name>`, with
 * the image as the body.
 *
 * @param {{ root_dir: string, getWorkspaceDir: () => string }} options
 * @returns {RequestHandler[]}
 */
export function createImageUploadHandlers({ root_dir, getWorkspaceDir }) {
  /**
   * @param {Request} req
   * @param {Response} res
   */
  const upload = async (req, res) => {
    const { issue, name } = req.query;
    const data = req.body;
    const type = Buffer.isBuffer(data) ? detectImageType(data) : null;
    if (!type) {
      res.status(415).json({
        ok: false,
        error: 'Only PNG, JPG, WebP, GIF, and AVIF images can be added'
      });
      return;
    }
    const base_name =
      (typeof name === 'string' && name.replace(/\.[^.]*$/, '')) || 'image';
    try {
      const url = await saveIssueFile({
        attachments_dir: resolveAttachmentsDir(root_dir),
        workspace_name: getWorkspaceName(getWorkspaceDir()),
        issue_id: typeof issue === 'string' && issue ? issue : NEW_ISSUE,
        source: 'ui',
        // From the content, because the name can say anything.
        name: `${base_name}.${type}`,
        data
      });
      res.status(201).json({
        ok: true,
        url,
        markdown: toImageMarkdown(`${base_name}.${type}`, url)
      });
    } catch (err) {
      res
        .status(400)
        .json({ ok: false, error: /** @type {Error} */ (err).message });
    }
  };

  /**
   * @param {any} err
   * @param {Request} _req
   * @param {Response} res
   * @param {NextFunction} next
   */
  const onError = (err, _req, res, next) => {
    if (err?.type !== 'entity.too.large') {
      next(err);
      return;
    }
    res
      .status(413)
      .json({ ok: false, error: 'The image is larger than 10 MB' });
  };

  return [
    express.raw({ type: () => true, limit: MAX_IMAGE_BYTES }),
    upload,
    /** @type {any} */ (onError)
  ];
}
