// Subject phrase → keyword (docs/RULE-LANGUAGE.md §5 "Subject → keyword resolution").
// Features are matched by semantic signature against FEATURES; built-ins and event fields by cue phrases.
// Anything that does not resolve to exactly one keyword becomes an undefined fact (always missing).
import { FEATURES, type Aggregate } from '../features/feature-table.js';

export const UNKNOWN_PREFIX = 'unknown:';

export interface AmountFilter {
  op: 'gte' | 'lte';
  n: number;
}

type FilterTag = 'failed' | 'succeeded' | 'amountGte10000' | 'amountLte100' | 'payeeNew' | null;

function filterTagOf(keyword: string): FilterTag {
  if (/^f\.(dev_fail_30m|failed_25m|failed_logins_\d+m|mins_since_fail)$/.test(keyword)) return 'failed';
  if (keyword === 'f.mins_since_login') return 'succeeded';
  if (keyword === 'f.dev_big_60m') return 'amountGte10000';
  if (keyword === 'f.small_card_10m') return 'amountLte100';
  if (keyword === 'f.out_new_sum_90m') return 'payeeNew';
  return null;
}

const OUT4 = ['BILL_PAY', 'CARD_TXN', 'MFS_CASHOUT', 'TRANSFER'];

function has(t: string, re: RegExp): boolean {
  return re.test(t);
}

/** Event types named in the phrase (sorted). */
function eventTypes(t: string): string[] {
  if (has(t, /outgoing payment/)) return [...OUT4];
  const out = new Set<string>();
  if (has(t, /\btransfers?\b|\bsent money\b|\bpaid\b.*\bpayee/)) out.add('TRANSFER');
  if (has(t, /cash[- ]?outs?\b|cashouts?\b/)) out.add('MFS_CASHOUT');
  if (has(t, /card (payments?|transactions?|charges?|purchases?)|(payments?|charges?|purchases?|transactions?) (on|with|using|made with) (the|this|that|a) (same )?card|\bcard was used\b/)) out.add('CARD_TXN');
  if (has(t, /\bbill(s| payments?)\b/)) out.add('BILL_PAY');
  if (has(t, /\blog(ged)? ?in|\blogins?\b|\bsign(ed)? ?in/)) out.add('LOGIN');
  if (has(t, /\bsim\b/)) out.add('SIM_SWAP');
  if (has(t, /password|\breset\b/)) out.add('PASSWORD_RESET');
  if (has(t, /device changes?|changed (the |their |its )?device|device (?:was|were|has been|got) changed|changed devices?|moved (the|their|this) account|new device|switched devices?/)) out.add('DEVICE_CHANGE');
  if (has(t, /beneficiar/)) out.add('BENEFICIARY_ADD');
  return [...out].sort();
}

/** Keys the phrase mentions; "same X"/"this X" is decisive when present. */
function keys(t: string): string[] {
  const explicit = /\b(?:same|this|that) (account|customer|card|device|payee)\b/g;
  const found = new Set<string>();
  for (const m of t.matchAll(explicit)) found.add(m[1]!);
  if (found.size === 0) {
    if (has(t, /\baccount\b/)) found.add('account');
    if (has(t, /\bcustomer\b|\bthey\b|\btheir\b|\bthem\b|\bhe\b|\bshe\b/)) found.add('customer');
    if (has(t, /\bcard\b/)) found.add('card');
    if (has(t, /\bdevice\b/)) found.add('device');
    if (has(t, /\bpayee\b|receiving account|recipient/)) found.add('payee');
  }
  const map: Record<string, string> = {
    account: 'account_id', customer: 'customer.id', card: 'card_id', device: 'device_id', payee: 'counterparty.account_id',
  };
  return [...found].map((k) => map[k]!);
}

function aggregate(t: string): Aggregate {
  if (has(t, /minutes? ago|minutes? since|minutes? (have|has) (passed|gone by|elapsed) since|how many minutes|how long ago/)) return 'minsSince';
  if (has(t, /\b(different|distinct|unique|separate)\b/)) return 'distinct';
  if (has(t, /\b(largest|biggest|highest|maximum|max|single largest)\b/)) return 'max';
  if (has(t, /\b(total|sum|combined|altogether|add(s|ed)? up)\b/)) return 'sum';
  if (has(t, /\b(memo|note|method|way|new device)\b|moved .* to|switched .* to|changed .* to/) && has(t, /\b(latest|last|most recent|previous)\b/)) return 'latest';
  return 'count';
}

function distinctField(t: string): string | undefined {
  if (has(t, /different (mfs )?agents?|distinct agents?/)) return 'agent_id';
  if (has(t, /(different|distinct) (devices?|phones?)/)) return 'device_id';
  if (has(t, /(different|distinct) (customers?|people|persons?)/)) return 'customer.id';
  if (has(t, /(different|distinct) (accounts?|senders?|payers?|sending accounts?)/)) return 'account_id';
  return undefined;
}

function latestField(t: string): string | undefined {
  if (has(t, /\bmemo|\bnote\b/)) return 'memo';
  if (has(t, /\bmethod\b|\bway\b|\bhow\b/)) return 'method';
  if (has(t, /new device|moved .* to|switched .* to|changed .* to/)) return 'new_device_id';
  return undefined;
}

function filterTag(t: string, amount: AmountFilter | null): FilterTag | 'other' {
  if (amount !== null) {
    if (amount.op === 'gte' && amount.n === 10000) return 'amountGte10000';
    if (amount.op === 'lte' && amount.n === 100) return 'amountLte100';
    return 'other'; // a threshold the table does not have ⇒ no keyword
  }
  if (has(t, /\bfail|unsuccessful|wrong password/)) return 'failed';
  if (has(t, /\bsuccessful|successfully|succeeded|worked\b/)) return 'succeeded';
  if (has(t, /never paid|not paid .* before|new payees?|first[- ]time payees?|payees? (they|the customer|this customer) (had )?never/)) return 'payeeNew';
  return null;
}

function windowMinutes(t: string): number | null {
  const m = /(?:in|during|over|within) the (?:last |past |previous )?(\d+) minutes?/.exec(t)
    ?? /(\d+) minutes? (?:before|prior to|leading up to)/.exec(t);
  return m === null ? null : Number(m[1]);
}

const CURRENT = String.raw`(?:this|the current) (?:one|event|payment|transfer|cash-?out|transaction|card payment|login)`;
const EXCLUDES_CURRENT = new RegExp(String.raw`\b(?:not|without|excluding|leaving out|leaving aside|apart from|except(?: for)?) (?:counting |including )?${CURRENT}|${CURRENT} (?:is |being )?(?:not counted|not included|excluded|does not count|doesn't count)`);
const INCLUDES_CURRENT = new RegExp(String.raw`${CURRENT} (?:is |being )?(?:also |too )?(?:counted|counting|included|counts)|with ${CURRENT} (?:counted|included)`);

function includesCurrent(t: string): boolean {
  if (EXCLUDES_CURRENT.test(t)) return false;
  if (INCLUDES_CURRENT.test(t)) return true;
  return has(t, /including (this|the current) (one|event|payment|transfer|cash-?out|transaction)|(this|the current) (one|event|payment|transfer|cash-?out|transaction) (included|too|also counts|counts too|as well)|counting (this|the current) (one|event|payment|transfer|cash-?out|transaction)|together with (this|the current)|plus (this|the current)|as well as (this|the current)/);
}

function looksLikeFeature(t: string): boolean {
  // Every feature window is in minutes; "days since …" without a window is a customer field.
  if (windowMinutes(t) === null && has(t, /\bdays?\b/)) return false;
  return windowMinutes(t) !== null
    || has(t, /minutes? ago|minutes? since|minutes? (have|has) (passed|gone by|elapsed)/)
    || has(t, /\b(number of|how many|times|count of|different|distinct|largest|biggest|highest|maximum|total|sum of)\b/)
    || (has(t, /\b(latest|last|most recent|previous)\b/) && has(t, /\b(memo|note|method|new device)\b|moved .* to|switched .* to|changed .* to/));
}

function resolveFeature(t: string, amount: AmountFilter | null): string | null {
  const agg = aggregate(t);
  const types = eventTypes(t).join(',');
  const win = windowMinutes(t);
  const inc = includesCurrent(t);
  const tag = filterTag(t, amount);
  if (tag === 'other') return null;
  const field = agg === 'distinct' ? distinctField(t) : agg === 'latest' ? latestField(t) : undefined;

  let candidates = Object.entries(FEATURES).filter(([kw, d]) =>
    d.agg === agg
    && [...d.types].sort().join(',') === types
    && d.window === win
    && d.includeCurrent === inc
    && filterTagOf(kw) === tag
    && (field === undefined || d.field === field));
  if (candidates.length > 1) {
    const ks = keys(t);
    const byKey = candidates.filter(([, d]) => ks.includes(d.key));
    if (byKey.length > 0) candidates = byKey;
  }
  return candidates.length === 1 ? candidates[0]![0] : null;
}

/** Cue table for built-in facts and event fields, tried in order (first hit wins). */
const CUES: Array<[RegExp, string | ((v: unknown, t: string) => string)]> = [
  // Event fields named by their keyword-table meaning (RL §2 "Event fields").
  [/\blog ?in (?:worked|succeeded|was successful)|whether the login/, 'event.success'],
  [/\bverdict\b/, (_v, t) => (/\bseq\b|earlier event/.test(t) ? 'event.ref_seq' : 'event.verdict')],
  [/seq of the earlier event|earlier event'?s? seq/, 'event.ref_seq'],
  [/device before the change|old device/, 'event.old_device_id'],
  [/device after the change/, 'event.new_device_id'],
  [/(?:saved payee|beneficiary)'?s? bank/, 'event.beneficiary.bank'],
  [/(?:saved payee|beneficiary)'?s? name/, 'event.beneficiary.name'],
  [/account saved as a payee|(?:saved payee|beneficiary)'?s? account/, 'event.beneficiary.account_id'],
  [/beneficiar|saved .* as a payee|added .* as a payee/, 'counterparty.mins_since_beneficiary_add'],
  [/first[- ]seen date|date .* first (paid|seen)/, 'event.counterparty.first_seen'],
  [/first[- ](paid|sent|seen)|days ago .* (paid|payee)|(paid|payee) .* days ago/, 'counterparty.first_seen_days'],
  [/confirmed|fraudster|known fraud/, 'counterparty.confirmed_fraud'],
  [/never paid|not paid .* before|new payee|first[- ]time payee|payee is new|paying for the first time/, 'counterparty.is_new'],
  [/per ?cent|%|percentage/, 'txn.amount_pct_of_monthly_avg'],
  [/\bhour\b|o'clock/, 'txn.hour'],
  // "made in the home city" is the yes/no fact; "the customer's home city" alone is the text field.
  [/home|usual (city|district|place|location)/, (v, t) => (/\b(made|happened|took place|done|sent|paid|whether|was in|is in)\b/.test(t) || typeof v !== 'string' ? 'txn.geo_is_home' : 'event.customer.home_geo')],
  [/balance|could still spend|available (money|funds)/, 'account.balance'],
  [/average monthly|monthly average|avg monthly/, 'event.customer.avg_monthly_out'],
  [/account (was )?opened|account age|age of the account|account is\b.*\bdays? old|days since .* opened/, 'event.customer.account_age_days'],
  [/last active|inactive|dormant|days since .* (active|activity)/, 'event.customer.last_active_days'],
  [/age band|\baged?\b|years old/, 'event.customer.age_band'],
  [/segment/, 'event.customer.segment'],
  [/merchant.*country|country.*merchant/, 'event.merchant.country'],
  [/merchant.*(category|sells|kind|type)|(category|kind|type).*merchant/, 'event.merchant.category'],
  [/merchant/, 'event.merchant.id'],
  [/biller|kind of bill|type of bill|bill category|bill is for/, 'event.biller_category'],
  [/entry mode|how the card was used|online|point of sale/, 'event.entry_mode'],
  [/\brail\b|sent (by|over|via|through|on)|goes (by|over|via)/, 'event.rail'],
  [/\bmemo\b|\bnote\b/, 'event.memo'],
  [/\bmethod\b|how .* reset/, 'event.method'],
  [/\bagent\b/, 'event.agent_id'],
  [/payee'?s? bank|bank of the payee|receiving bank/, 'event.counterparty.bank'],
  [/payee'?s? name|name of the payee/, 'event.counterparty.name'],
  [/payee'?s? account|payee account/, 'event.counterparty.account_id'],
  [/own account|customer'?s? account|sending account|account (?:the money|it|the payment|the transfer) (?:is |was )?(?:taken|comes?|came|sent|paid|debited|made) from|account (?:being )?debited|^(?:the )?account(?: id)?$/, 'event.account_id'],
  [/^(?:the )?customer(?:'?s? id)?$|customer id|id of the customer/, 'event.customer.id'],
  [/\bcard\b/, 'event.card_id'],
  [/\bdevice\b|\bphone\b/, 'event.device_id'],
  [/source country|remittance .* from|came from|sent from abroad/, 'event.source_country'],
  [/salary .* paid|employer|who paid/, 'event.source'],
  [/where .* made|\bcity\b|\bdistrict\b|\blocation\b|\bplace\b|\bmade (from|in)\b/, 'event.geo'],
  [/\bamount\b|\btaka\b/, 'event.amount'],
  [/\btype\b|kind of event/, 'event.type'],
];

/**
 * Resolve a subject phrase. `value` is the leaf's value (helps pick between a boolean built-in and
 * a string field). Returns a keyword, or an UNKNOWN_PREFIX name for something the table lacks.
 */
export function resolveSubject(subject: string, value: unknown, amount: AmountFilter | null): string {
  const t = subject.toLowerCase().replace(/\s+/g, ' ').trim();
  // Built-ins that look like features ("minutes ago", "days ago") are matched first.
  if (/beneficiar|saved .* as a payee|added .* as a payee/.test(t) && /minutes?/.test(t)) {
    return 'counterparty.mins_since_beneficiary_add';
  }
  if (looksLikeFeature(t)) return resolveFeature(t, amount) ?? `${UNKNOWN_PREFIX}${t}`;
  for (const [re, kw] of CUES) {
    if (re.test(t)) return typeof kw === 'string' ? kw : kw(value, t);
  }
  return `${UNKNOWN_PREFIX}${t}`;
}

/** Boolean predicates said without a comparator ("it's a transfer to a payee they have never paid before"). */
export function resolvePredicate(clause: string): string | null {
  const t = clause.toLowerCase();
  if (/never paid|not paid .* before|new payee|first[- ]time payee|payee is new|paying .* for the first time/.test(t)) return 'counterparty.is_new';
  if (/confirmed|fraudster|known fraud/.test(t)) return 'counterparty.confirmed_fraud';
  if (/home|usual (city|district|place|location)/.test(t)) return 'txn.geo_is_home';
  return null;
}

/** A predicate said in the negative ("away from home") compares with false. */
export function predicateValue(fact: string, clause: string): boolean {
  if (fact === 'txn.geo_is_home') return !/other than|\bnot\b|n't\b|outside|away from|elsewhere|different|another/i.test(clause);
  return true;
}
