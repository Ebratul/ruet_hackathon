import type { Request, Response } from 'express';
import { errorBody } from '../../utils/http-error.js';
import { payloadKey } from '../../utils/canonical-json.js';
import { emptyRuleset } from '../rules/compile.js';
import { createSession } from '../session/session.js';
import { getSession, putSession } from '../session/session-store.js';
import { submit } from '../sequencer/sequencer.js';
import { validateEvent } from '../validation/validate-event.js';
import { validateAgainstSession } from '../validation/validate-session.js';

function send(res: Response, status: number, body: string): void {
  res.status(status).type('application/json').send(body);
}

/** POST /decide: validate → session → sequencer (waits for its turn) → stored response. */
export async function handleDecide(_req: Request, res: Response): Promise<void> {
  const event = res.locals.event as Record<string, unknown>;

  const invalid = validateEvent(event);
  if (invalid !== null) return send(res, invalid.status, errorBody(invalid.error));

  const sessionId = event.session_id as string;
  let session = getSession(sessionId);
  if (session === undefined) {
    if (event.type !== 'SESSION_START') return send(res, 400, errorBody('UNKNOWN_SESSION'));
    // The night exists from SESSION_START on, even if its rules fail to compile (RL §1.8).
    const config = event.config as Record<string, unknown>;
    session = createSession(sessionId, config, emptyRuleset(config.rules as Record<string, unknown>));
    putSession(session);
  }

  session.lastActivity = performance.now();
  const unknown = validateAgainstSession(session, event);
  if (unknown !== null) return send(res, unknown.status, errorBody(unknown.error));

  const stored = await submit(session, event, payloadKey(event));
  send(res, stored.status, stored.body);
}
