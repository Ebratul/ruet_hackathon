// Structural validation of one event (PS §7, §8.4). Returns the first problem found, or null.
// Session-dependent checks (UNKNOWN_SESSION, UNKNOWN_ACCOUNT) live in validate-session.ts.
import {
  AGE_BANDS, ENTRY_MODES, EVENT_TYPES, RAILS, SEGMENTS, VERDICTS,
} from '../../config/constants.js';
import { parseDateDay, parseTimestamp } from '../../utils/time.js';
import { httpError, type HttpError } from '../../utils/http-error.js';

type Obj = Record<string, unknown>;
type Kind =
  | 'string' | 'int' | 'nonNegInt' | 'posInt' | 'bool' | 'ts' | 'object' | 'array'
  | readonly string[]; // enum

class Invalid extends Error {
  constructor(readonly code: 'MISSING_FIELD' | 'INVALID_FIELD') { super(code); }
}

function isObj(v: unknown): v is Obj {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function checkKind(v: unknown, kind: Kind): boolean {
  if (Array.isArray(kind)) return typeof v === 'string' && kind.includes(v);
  switch (kind) {
    case 'string': return typeof v === 'string';
    case 'int': return typeof v === 'number' && Number.isSafeInteger(v);
    case 'nonNegInt': return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
    case 'posInt': return typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
    case 'bool': return typeof v === 'boolean';
    case 'ts': return parseTimestamp(v) !== null;
    case 'object': return isObj(v);
    case 'array': return Array.isArray(v);
    default: return false;
  }
}

/** Required field: absent or null ⇒ MISSING_FIELD; wrong type/value ⇒ INVALID_FIELD. */
function req(o: Obj, key: string, kind: Kind): unknown {
  const v = o[key];
  if (v === undefined || v === null) throw new Invalid('MISSING_FIELD');
  if (!checkKind(v, kind)) throw new Invalid('INVALID_FIELD');
  return v;
}

/** Optional field: absent or null is fine. */
function opt(o: Obj, key: string, kind: Kind): void {
  const v = o[key];
  if (v === undefined || v === null) return;
  if (!checkKind(v, kind)) throw new Invalid('INVALID_FIELD');
}

function customer(e: Obj): void {
  const c = req(e, 'customer', 'object') as Obj;
  req(c, 'id', 'string');
  req(c, 'segment', SEGMENTS);
  req(c, 'age_band', AGE_BANDS);
  req(c, 'account_age_days', 'nonNegInt');
  req(c, 'last_active_days', 'nonNegInt');
  req(c, 'avg_monthly_out', 'nonNegInt');
  req(c, 'home_geo', 'string');
}

function money(e: Obj): void {
  customer(e);
  req(e, 'account_id', 'string');
  req(e, 'amount', 'posInt');
}

function counterparty(e: Obj): void {
  const cp = req(e, 'counterparty', 'object') as Obj;
  req(cp, 'account_id', 'string');
  req(cp, 'bank', 'string');
  req(cp, 'name', 'string');
  // first_seen: the key is required, null is a valid value (PS §7.6).
  if (!('first_seen' in cp)) throw new Invalid('MISSING_FIELD');
  if (cp.first_seen !== null && parseDateDay(cp.first_seen) === null) throw new Invalid('INVALID_FIELD');
}

function ruleset(r: unknown): void {
  // Rulesets from the grader are always well-formed (RL §1.1); only the container is checked.
  if (!isObj(r)) throw new Invalid('INVALID_FIELD');
}

const TYPE_FIELDS: Record<string, (e: Obj) => void> = {
  ANALYST_VERDICT: (e) => { req(e, 'ref_seq', 'posInt'); req(e, 'verdict', VERDICTS); },
  BENEFICIARY_ADD: (e) => {
    customer(e);
    const b = req(e, 'beneficiary', 'object') as Obj;
    req(b, 'account_id', 'string'); req(b, 'bank', 'string'); req(b, 'name', 'string');
  },
  BILL_PAY: (e) => { money(e); req(e, 'biller_category', 'string'); },
  CARD_TXN: (e) => {
    money(e);
    req(e, 'card_id', 'string');
    const m = req(e, 'merchant', 'object') as Obj;
    req(m, 'id', 'string'); req(m, 'category', 'string'); req(m, 'country', 'string');
    req(e, 'entry_mode', ENTRY_MODES);
  },
  DEVICE_CHANGE: (e) => { customer(e); req(e, 'old_device_id', 'string'); req(e, 'new_device_id', 'string'); },
  LOGIN: (e) => { customer(e); req(e, 'device_id', 'string'); req(e, 'geo', 'string'); req(e, 'success', 'bool'); },
  MFS_CASHOUT: (e) => { money(e); req(e, 'agent_id', 'string'); req(e, 'geo', 'string'); opt(e, 'memo', 'string'); },
  PASSWORD_RESET: (e) => { customer(e); req(e, 'device_id', 'string'); req(e, 'method', 'string'); },
  REMITTANCE_IN: (e) => { money(e); req(e, 'source_country', 'string'); },
  RULES_UPDATE: (e) => { ruleset(req(e, 'rules', 'object')); },
  SALARY_CREDIT: (e) => { money(e); req(e, 'source', 'string'); },
  SESSION_END: () => {},
  SESSION_START: (e) => {
    const c = req(e, 'config', 'object') as Obj;
    req(c, 'night_start', 'ts');
    req(c, 'night_end', 'ts');
    req(c, 'hold_capacity_per_hour', 'nonNegInt');
    req(c, 'gap_timeout_ms', 'nonNegInt');
    const accounts = req(c, 'accounts', 'array') as unknown[];
    for (const a of accounts) {
      if (!isObj(a)) throw new Invalid('INVALID_FIELD');
      req(a, 'account_id', 'string'); req(a, 'customer_id', 'string'); req(a, 'balance', 'int');
    }
    ruleset(req(c, 'rules', 'object'));
  },
  SIM_SWAP: (e) => { customer(e); },
  TRANSFER: (e) => {
    money(e);
    req(e, 'rail', RAILS);
    req(e, 'device_id', 'string');
    req(e, 'geo', 'string');
    counterparty(e);
    opt(e, 'memo', 'string');
  },
};

/** Envelope + type fields. Order: envelope presence/types, then type known, then type fields. */
export function validateEvent(e: Obj): HttpError | null {
  try {
    req(e, 'session_id', 'string');
    req(e, 'seq', 'posInt');
    const type = req(e, 'type', 'string') as string;
    req(e, 'ts', 'ts');
    req(e, 'received_at', 'ts');
    // PS §7.2: received_at is "never earlier than ts" — an event that breaks this has an impossible value.
    if (parseTimestamp(e.received_at)!.epochSec < parseTimestamp(e.ts)!.epochSec) return httpError(400, 'INVALID_FIELD');
    if (!(EVENT_TYPES as readonly string[]).includes(type)) return httpError(400, 'UNKNOWN_TYPE');
    TYPE_FIELDS[type]!(e);
    return null;
  } catch (err) {
    if (err instanceof Invalid) return httpError(400, err.code);
    throw err;
  }
}
