// One condition leaf: "<subject> <comparator> <value>" in the desk's words (RL §1.7).
import { AGE_BANDS } from '../../config/constants.js';
import type { Condition, Operator } from './types.js';
import { PLAIN_ENUM_ITEM, plainEnum } from './enum-words.js';
import { factKind } from './fact-kind.js';
import { predicateValue, resolvePredicate, resolveSubject, UNKNOWN_PREFIX, type AmountFilter } from './subject-resolver.js';

export interface Parsed {
  cond: Condition;
  /** Lower is better: 0 known keyword, 1 unknown subject with a comparator, 10 unparseable clause. */
  cost: number;
}

/** Literal store shared with the compiler: __Q0__ → the quoted string, __L0__ → a list of values. */
export interface Literals {
  quoted: string[];
  lists: unknown[][];
}

const UNIT = String.raw`(?:\s+(?:taka|tk|minutes?|mins?|times?|days?|hours?|percent|per cent|%|payments?|transfers?|logins?|cash-?outs?|old))*(?:\s+ago)?`;
const NUM = String.raw`(-?\d+)`;

interface NumericPattern { re: RegExp; op: Operator }

// Order matters: "no more than" before "more than"; "at least"/"at most" before bare forms.
const NUMERIC: NumericPattern[] = [
  { re: new RegExp(String.raw`\bno more than ${NUM}`, 'i'), op: 'lte' },
  { re: new RegExp(String.raw`\bno fewer than ${NUM}`, 'i'), op: 'gte' },
  { re: new RegExp(String.raw`\bat least ${NUM}`, 'i'), op: 'gte' },
  { re: new RegExp(String.raw`\bat most ${NUM}`, 'i'), op: 'lte' },
  { re: new RegExp(String.raw`\b(?:more|greater|higher|larger|bigger) than ${NUM}`, 'i'), op: 'gt' },
  { re: new RegExp(String.raw`\b(?:less|fewer|lower|smaller) than ${NUM}`, 'i'), op: 'lt' },
  { re: new RegExp(String.raw`${NUM}${UNIT}\s+or[ _](?:more|greater|higher|above)\b`, 'i'), op: 'gte' },
  { re: new RegExp(String.raw`${NUM}${UNIT}\s+or[ _](?:less|fewer|lower|below)\b`, 'i'), op: 'lte' },
];

interface NumericHit { op: Operator; n: number; index: number; text: string }

function numericHits(s: string): NumericHit[] {
  const hits: NumericHit[] = [];
  let rest = s;
  for (const p of NUMERIC) {
    const re = new RegExp(p.re.source, 'gi');
    for (const m of rest.matchAll(re)) {
      hits.push({ op: p.op, n: Number(m[1]), index: m.index, text: m[0] });
      // Blank out so a shorter pattern does not match inside it again.
      rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);
    }
  }
  return hits.sort((a, b) => a.index - b.index);
}

/** Remove the number and comparator words of a hit, keeping unit words ("minutes ago", "times"). */
function stripHit(s: string, h: NumericHit): string {
  const units = h.text
    .replace(/-?\d+/, ' ')
    .replace(/\b(no more than|no fewer than|at least|at most|(more|greater|higher|larger|bigger|less|fewer|lower|smaller) than|or[ _](more|greater|higher|above|less|fewer|lower|below))\b/gi, ' ');
  return `${s.slice(0, h.index)} ${units} ${s.slice(h.index + h.text.length)}`;
}

const AMOUNT_FILTER_PREFIX = /\b(?:of|worth|for|amounting to|each of|(?:whose|with an?|with|where the|each with an?|that had an?|having an?) amounts? (?:is|was|were|are|of)|each (?:for|of))\s*$/i;

function parseValue(raw: string, lit: Literals): { ok: true; v: unknown } | { ok: false } {
  const s = raw.trim().replace(/[.,;]+$/, '').trim();
  let m: RegExpExecArray | null;
  if ((m = /^(?:the string\s+)?__Q(\d+)__$/i.exec(s))) return { ok: true, v: lit.quoted[Number(m[1])] };
  if ((m = /^(?:the number\s+)?(-?\d+)(?:\s+(?:taka|minutes?|days?|hours?))?$/i.exec(s))) return { ok: true, v: Number(m[1]) };
  if (/^(?:the (?:boolean|value)\s+)?true$/i.test(s)) return { ok: true, v: true };
  if (/^(?:the (?:boolean|value)\s+)?false$/i.test(s)) return { ok: true, v: false };
  if (/^null$/i.test(s)) return { ok: true, v: null };
  if ((m = /^__L(\d+)__$/.exec(s))) return { ok: true, v: lit.lists[Number(m[1])] };
  if (/^[A-Z][A-Z0-9_+\-]*$/.test(s)) return { ok: true, v: s }; // published enum in caps, e.g. RTGS
  const plain = plainEnum(s);
  if (plain !== undefined) return { ok: true, v: plain };
  return { ok: false };
}

// Plain-word enum values (RL §1.7 "Published enum values").
const ENUM_WORDS: Array<[RegExp, string, string]> = [
  [/\belderly\b/i, 'event.customer.segment', 'ELDERLY'],
  [/\bstudents?\b/i, 'event.customer.segment', 'STUDENT'],
  [/\bsalaried\b/i, 'event.customer.segment', 'SALARIED'],
  [/\bbusiness (customers?|segment)\b|\bsegment is business\b|\bcustomer is a business\b/i, 'event.customer.segment', 'BUSINESS'],
  [/\bexpat famil(y|ies)\b/i, 'event.customer.segment', 'EXPAT_FAMILY'],
  [/\bgeneral (customers?|segment)\b|\bsegment is general\b/i, 'event.customer.segment', 'GENERAL'],
  [/\b(sent|goes|made|paid|done) (by|over|via|through|on|using) RTGS\b|\bRTGS\b/, 'event.rail', 'RTGS'],
  [/\b(sent|goes|made|paid|done) (by|over|via|through|on|using) NPSB\b|\bNPSB\b/, 'event.rail', 'NPSB'],
  [/\b(sent|goes|made|paid|done) (by|over|via|through|on|using) BEFTN\b|\bBEFTN\b/, 'event.rail', 'BEFTN'],
  [/\binternal (transfer|rail)|(by|over|via|through|on) the internal rail|\bINTERNAL\b/i, 'event.rail', 'INTERNAL'],
  [/\bonline\b/i, 'event.entry_mode', 'ONLINE'],
  [/\bpoint of sale\b|\bPOS\b|in person/i, 'event.entry_mode', 'POS'],
];

function enumPredicate(clause: string): Parsed | null {
  for (const [re, fact, value] of ENUM_WORDS) {
    if (re.test(clause)) return { cond: { fact, op: 'eq', value }, cost: 0 };
  }
  return null;
}

function ageBand(clause: string): Parsed | null {
  if (!/\baged?\b|years old|age band|or[ _]older|and older|\b60\+/i.test(clause)) return null;
  const range = /(\d+)\s*(?:-|to|through)\s*(\d+)/.exec(clause);
  if (range) {
    const band = `${range[1]}-${range[2]}`;
    if ((AGE_BANDS as readonly string[]).includes(band)) return { cond: { fact: 'event.customer.age_band', op: 'eq', value: band } , cost: 0 };
  }
  if (/\b60\b.*(or[ _]more|or[ _]older|\+|and over|and above)|60\+|at least 60/i.test(clause)) {
    return { cond: { fact: 'event.customer.age_band', op: 'eq', value: '60+' }, cost: 0 };
  }
  return null;
}

/** Fields whose values are published enums, so a plain word can name the value. */
const ENUM_FACTS: ReadonlySet<string> = new Set(['event.verdict', 'event.type', 'event.rail', 'event.entry_mode', 'event.customer.segment']);

const ORDERING: ReadonlySet<Operator> = new Set<Operator>(['gt', 'gte', 'lt', 'lte']);

function leaf(subject: string, op: Operator, value: unknown, amount: AmountFilter | null): Parsed {
  const fact = resolveSubject(subject, value, amount);
  let cost = fact.startsWith(UNKNOWN_PREFIX) ? 1 : 0;
  // "at least 2" on a text or yes/no fact is a misparse (e.g. two clauses glued together): the parser
  // should prefer any honest split. A lone deliberate mismatch still compiles (the leaf is then false).
  const kind = factKind(fact);
  if (ORDERING.has(op) && (kind === 'string' || kind === 'boolean')) {
    // An ordering on a text/yes-no field names something the table does not define ("the device's reputation
    // score is less than 20"): the leaf reads an undefined (missing) fact, as RL §1.6 item 5 says.
    return { cond: { fact: `${UNKNOWN_PREFIX}${subject.trim().toLowerCase()}`, op, value }, cost: cost + 10 };
  }
  return { cond: { fact, op, value }, cost };
}

/** Parse one clause into a leaf; null if it holds zero or several comparisons. */
export function parseLeaf(clauseIn: string, lit: Literals): Parsed | null {
  const clause = clauseIn.trim().replace(/^(?:that|whether)\s+/i, '').replace(/[\s.,;:]+$/, '');
  if (clause === '') return null;
  let m: RegExpExecArray | null;

  if ((m = /^(.*?)\s+(?:is|are|was|were)\s+(?:either\s+)?missing[ _]or[ _]null$/i.exec(clause))) {
    return leaf(m[1]!, 'is_missing', null, null);
  }
  if ((m = /^(.*?)\s+contains_any_of\s+(.+)$/i.exec(clause))) {
    const v = parseValue(m[2]!, lit);
    const list = v.ok ? (Array.isArray(v.v) ? v.v : [v.v]) : null;
    return list === null ? null : leaf(m[1]!, 'contains_any', list, null);
  }
  if ((m = /^(.*?)\s+(?:is|are|was|were)\s+none of(?: these| the following)?(?: values)?:?\s+(.+)$/i.exec(clause))) {
    const v = parseValue(m[2]!, lit);
    return v.ok ? leaf(m[1]!, 'not_in', Array.isArray(v.v) ? v.v : [v.v], null) : null;
  }
  if ((m = /^(.*?)\s+(?:is|are|was|were)\s+(?:any\s+)?one of(?: these| the following)?(?: values)?:?\s+(.+)$/i.exec(clause))) {
    const v = parseValue(m[2]!, lit);
    return v.ok ? leaf(m[1]!, 'in', Array.isArray(v.v) ? v.v : [v.v], null) : null;
  }
  if ((m = /^(.*?)\s+(?:is|are|was|were)\s+(?:not equal to|something other than|different from|other than)\s+(.+)$/i.exec(clause))) {
    const v = parseValue(m[2]!, lit);
    return v.ok ? leaf(m[1]!, 'neq', v.v, null) : null;
  }

  const age = ageBand(clause);
  if (age) return age;

  // Numeric comparisons; a second "of 10000 Taka or more" is the feature's amount filter.
  const hits = numericHits(clause);
  if (hits.length > 0) {
    let filter: AmountFilter | null = null;
    let cmp = hits;
    if (hits.length > 1) {
      const f = hits.find((h) => AMOUNT_FILTER_PREFIX.test(clause.slice(0, h.index)) && (h.op === 'gte' || h.op === 'lte'));
      if (f === undefined || hits.length > 2) return null;
      filter = { op: f.op as 'gte' | 'lte', n: f.n };
      cmp = hits.filter((h) => h !== f);
    }
    const h = cmp[0]!;
    let base = clause;
    const f = hits.find((x) => !cmp.includes(x));
    if (f !== undefined) {
      const pre = AMOUNT_FILTER_PREFIX.exec(clause.slice(0, f.index));
      const from = pre === null ? f.index : pre.index;
      const to = f.index + f.text.length;
      base = clause.slice(0, from) + ' '.repeat(to - from) + clause.slice(to);
    }
    let subject = stripHit(base, h);
    subject = subject.replace(/\s+(?:is|are|was|were|equals|reached|reaches|comes to)\s*$/i, '');
    return leaf(subject, h.op, h.n, filter);
  }

  // "<subject> was 0 minutes ago": an exact minutes-since value.
  if ((m = /^(.*?)\s+(?:was|happened|took place)\s+(-?\d+)\s+minutes?\s+ago$/i.exec(clause))) {
    return leaf(`${m[1]!} minutes ago`, 'eq', Number(m[2]), null);
  }

  // Equality: "<subject> is/equals <literal>" with the literal at the end.
  if ((m = /^(.*?)\s+(?:is equal to|equals|is|are|was|were)\s+((?:the (?:string|number|boolean|value)\s+)?(?:__Q\d+__|__L\d+__|-?\d+(?:\s+(?:[Tt]aka|[Tt]k|minutes?|days?|hours?))?|true|false|null|[A-Z][A-Z0-9_+\-]*))$/.exec(clause))) {
    const v = parseValue(m[2]!, lit);
    if (v.ok) return leaf(m[1]!, 'eq', v.v, null);
  }
  // A quoted value right after a place or kind word: "was made from "Chittagong"", "the bill is for "ELECTRICITY"".
  if ((m = /^(.*\S)\s+(__Q\d+__)$/.exec(clause))) {
    const v = parseValue(m[2]!, lit);
    if (v.ok) return leaf(m[1]!, 'eq', v.v, null);
  }

  // "<enum field> is <plain word>": "the analysts' verdict is legit", "the rail is internal".
  if ((m = new RegExp(String.raw`^(.*?)\s+(?:is equal to|equals|is|was)\s+(?:an? )?(${PLAIN_ENUM_ITEM})$`, 'i').exec(clause))) {
    const v = plainEnum(m[2]!);
    if (v !== undefined) {
      const fact = resolveSubject(m[1]!, v, null);
      if (ENUM_FACTS.has(fact)) return { cond: { fact, op: 'eq', value: v }, cost: 0 };
    }
  }

  // A bare predicate ("the payee is new", "sent by RTGS") is one short clause: if the clause still holds a
  // number, a quoted value or an "and", it is several clauses glued together and must be split instead.
  if (/\band\b|\d|__[QL]\d+__/i.test(clause)) return null;
  const en = enumPredicate(clause);
  if (en) return en;
  if (/^(?:it'?s|it is|this is|(?:the|this) (?:event|transaction|payment) is) an? (?:transfer|mfs cash-?out|cash-?out|card payment|card transaction|bill payment)$/i.test(clause)) {
    const word = clause.toLowerCase();
    const type = word.includes('transfer') ? 'TRANSFER' : word.includes('cash') ? 'MFS_CASHOUT' : word.includes('card') ? 'CARD_TXN' : 'BILL_PAY';
    return { cond: { fact: 'event.type', op: 'eq', value: type }, cost: 0 };
  }
  const pred = resolvePredicate(clause);
  if (pred) return { cond: { fact: pred, op: 'eq', value: predicateValue(pred, clause) }, cost: 0 };
  return null;
}
