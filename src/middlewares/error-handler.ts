import type { NextFunction, Request, Response } from 'express';
import { errorBody } from '../utils/http-error.js';

/** C11: never an HTML error page. Body-parser failures on /decide are malformed bodies. */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;
  const isBodyError = typeof err === 'object' && err !== null && 'type' in err;
  if (req.path === '/decide' && isBodyError) {
    res.status(400).type('application/json').send(errorBody('MALFORMED_JSON'));
    return;
  }
  console.error('[error-handler]', err);
  res.status(400).type('application/json').send(errorBody('MALFORMED_JSON'));
}

export function notFound(_req: Request, res: Response): void {
  res.status(404).type('application/json').send(errorBody('NOT_FOUND'));
}

export function methodNotAllowed(_req: Request, res: Response): void {
  res.status(405).type('application/json').send(errorBody('METHOD_NOT_ALLOWED'));
}
