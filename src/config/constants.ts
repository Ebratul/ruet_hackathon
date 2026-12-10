// Enumerations and event classes from the Problem Statement §7–§8 (see docs/api-contract.md).

export const EVENT_TYPES = [
  'ANALYST_VERDICT', 'BENEFICIARY_ADD', 'BILL_PAY', 'CARD_TXN', 'DEVICE_CHANGE', 'LOGIN',
  'MFS_CASHOUT', 'PASSWORD_RESET', 'REMITTANCE_IN', 'RULES_UPDATE', 'SALARY_CREDIT',
  'SESSION_END', 'SESSION_START', 'SIM_SWAP', 'TRANSFER',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const MONEY_IN_TYPES: ReadonlySet<string> = new Set(['SALARY_CREDIT', 'REMITTANCE_IN']);
/** OUT4: "outgoing payments (transfers, MFS cash-outs, card payments or bill payments)". */
export const MONEY_OUT_TYPES: ReadonlySet<string> = new Set(['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY']);

export const RAILS = ['NPSB', 'BEFTN', 'RTGS', 'INTERNAL'] as const;
export const SEGMENTS = ['STUDENT', 'SALARIED', 'BUSINESS', 'ELDERLY', 'EXPAT_FAMILY', 'GENERAL'] as const;
export const AGE_BANDS = ['18-25', '26-35', '36-45', '46-59', '60+'] as const;
export const ENTRY_MODES = ['ONLINE', 'POS'] as const;
export const VERDICTS = ['FRAUD', 'LEGIT'] as const;

export const DECISIONS = ['APPROVE', 'HOLD', 'DECLINE'] as const;
export type Decision = (typeof DECISIONS)[number];
/** AMBIGUITY A1 (confirmed): most severe matched decision wins. */
export const DECISION_SEVERITY: Record<Decision, number> = { APPROVE: 0, HOLD: 1, DECLINE: 2 };

export const FRAUD_REASONS = [
  'ACCOUNT_TAKEOVER', 'MULE_ACTIVITY', 'SOCIAL_ENGINEERING_SCAM', 'CARD_TESTING', 'DORMANT_REACTIVATION',
] as const;
export type Reason = (typeof FRAUD_REASONS)[number] | 'NONE';

export const ACK_BODY = '{"decision":"ACK","reason_codes":["NONE"],"matched_rules":[],"actions":[]}';

/** Keep a night's state this long after SESSION_END was processed (AMBIGUITY A9). */
export const SESSION_TTL_AFTER_END_MS = 30 * 60 * 1000;
/** Evict a night with no request for this long, even without SESSION_END (bounded memory over 48 h). */
export const SESSION_IDLE_TTL_MS = 3 * 60 * 60 * 1000;
