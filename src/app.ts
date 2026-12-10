import express from 'express';
import { readJsonBody } from './middlewares/raw-json-body.js';
import { errorHandler, methodNotAllowed, notFound } from './middlewares/error-handler.js';
import { handleDecide } from './modules/decide/decide-controller.js';

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);

  // C13: health does no work and never touches session state.
  app.get('/health', (_req, res) => {
    res.status(200).type('application/json').send('{"status":"ok"}');
  });
  app.all('/health', methodNotAllowed);

  app.post('/decide', express.text({ type: () => true, limit: '1mb' }), readJsonBody, handleDecide);
  app.all('/decide', methodNotAllowed);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
