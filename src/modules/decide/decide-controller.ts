import type { Request, Response } from 'express';
import { ACK_BODY } from '../../config/constants.js';

/** Phase 1 placeholder: every event gets the plain ACK. Replaced in Phase 2. */
export function handleDecide(_req: Request, res: Response): void {
  res.status(200).type('application/json').send(ACK_BODY);
}
