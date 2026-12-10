import { MONEY_IN_TYPES, MONEY_OUT_TYPES } from '../../config/constants.js';
import { getPath } from '../../utils/path.js';
import { httpError, type HttpError } from '../../utils/http-error.js';
import type { Session } from '../session/session.js';

/** UNKNOWN_ACCOUNT: a money event's account, or an INTERNAL transfer's payee, is not of this night. */
export function validateAgainstSession(s: Session, e: Record<string, unknown>): HttpError | null {
  const type = e.type as string;
  if (!MONEY_IN_TYPES.has(type) && !MONEY_OUT_TYPES.has(type)) return null;
  if (!s.accounts.has(e.account_id as string)) return httpError(400, 'UNKNOWN_ACCOUNT');
  if (type === 'TRANSFER' && e.rail === 'INTERNAL') {
    const payee = getPath(e, 'counterparty.account_id');
    if (typeof payee !== 'string' || !s.accounts.has(payee)) return httpError(400, 'UNKNOWN_ACCOUNT');
  }
  return null;
}
