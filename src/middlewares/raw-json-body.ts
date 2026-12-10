import type { NextFunction, Request, Response } from 'express';
import { errorBody } from '../utils/http-error.js';

/**
 * C10: the body is read as text (any content type) and parsed here, so that invalid JSON and
 * valid-but-not-an-object JSON both answer 400 {"error":"MALFORMED_JSON"}.
 */
export function readJsonBody(req: Request, res: Response, next: NextFunction): void {
  const raw: unknown = req.body;
  let parsed: unknown;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : undefined;
  } catch {
    parsed = undefined;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    res.status(400).type('application/json').send(errorBody('MALFORMED_JSON'));
    return;
  }
  res.locals.event = parsed as Record<string, unknown>;
  next();
}
