// RL §1.3–§1.4 and PS §10.2 step 4. Pure and synchronous.
import { DECISION_SEVERITY, type Decision } from '../../config/constants.js';
import type { CompiledRuleset, Condition, EngineResult, FactLookup } from './types.js';

function isScalar(v: unknown): v is string | number | boolean {
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
}

function norm(s: string): string {
  return s.normalize('NFC').toLowerCase();
}

/** One leaf. Every operator except is_missing is false on a missing fact or a type mismatch. */
export function evalLeaf(x: unknown, op: string, v: unknown): boolean {
  if (op === 'is_missing') return x === undefined || x === null;
  if (x === undefined || x === null) return false;
  switch (op) {
    case 'eq':
      return isScalar(x) && isScalar(v) && typeof x === typeof v && x === v;
    case 'neq':
      return isScalar(x) && isScalar(v) && typeof x === typeof v && x !== v;
    case 'gt': return typeof x === 'number' && typeof v === 'number' && x > v;
    case 'gte': return typeof x === 'number' && typeof v === 'number' && x >= v;
    case 'lt': return typeof x === 'number' && typeof v === 'number' && x < v;
    case 'lte': return typeof x === 'number' && typeof v === 'number' && x <= v;
    case 'in':
      return isScalar(x) && Array.isArray(v) && v.some((e) => typeof e === typeof x && e === x);
    case 'not_in':
      return isScalar(x) && Array.isArray(v) && !v.some((e) => typeof e === typeof x && e === x);
    case 'contains_any':
      return typeof x === 'string' && Array.isArray(v)
        && v.some((e) => typeof e === 'string' && norm(x).includes(norm(e)));
    default:
      return false;
  }
}

export function evalCondition(c: Condition, facts: FactLookup): boolean {
  if ('all' in c) return c.all.every((k) => evalCondition(k, facts));
  if ('any' in c) return c.any.some((k) => evalCondition(k, facts));
  if ('not' in c) return !evalCondition(c.not, facts);
  return evalLeaf(facts(c.fact), c.op, c.value);
}

/** Runs enabled rules in order; AMBIGUITY A1/A2: most severe decision wins (DECLINE > HOLD > APPROVE); reasons only from rules with the winning decision, in order. */
export function runRuleset(rs: CompiledRuleset, facts: FactLookup): EngineResult {
  const matched: string[] = [];
  const hits: { decision: Decision; reason: string }[] = [];
  let decision: Decision | null = null;
  let freeze = false;
  const declineFreezes: boolean[] = [];
  for (const rule of rs.rules) {
    if (!evalCondition(rule.when, facts)) continue;
    matched.push(rule.id);
    hits.push({ decision: rule.then.decision, reason: rule.then.reason });
    if (decision === null || DECISION_SEVERITY[rule.then.decision] > DECISION_SEVERITY[decision]) {
      decision = rule.then.decision;
    }
    if (rule.then.decision === 'DECLINE') declineFreezes.push(rule.then.freeze);
    if (rule.stop) break;
  }
  if (decision === null) {
    return { decision: rs.default.decision, reasonCodes: [rs.default.reason], matchedRules: [], freeze: false };
  }
  if (decision === 'DECLINE') freeze = declineFreezes.some(Boolean);
  // Organiser clarification (10 Dec): reasons only from matched rules whose decision is the winning one.
  const reasons: string[] = [];
  for (const h of hits) if (h.decision === decision && !reasons.includes(h.reason)) reasons.push(h.reason);
  const fraud = reasons.filter((r) => r !== 'NONE');
  return { decision, reasonCodes: fraud.length > 0 ? fraud : ['NONE'], matchedRules: matched, freeze };
}
