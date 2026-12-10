import type { Decision, Reason } from '../../config/constants.js';

export type Operator =
  | 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'not_in' | 'contains_any' | 'is_missing';

export type Condition =
  | { fact: string; op: Operator; value: unknown }
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition };

export interface RuleOutcome {
  decision: Decision;
  reason: Reason;
  freeze: boolean;
}

export interface CompiledRule {
  id: string;
  priority: number;
  when: Condition;
  then: RuleOutcome;
  stop: boolean;
}

export interface CompiledRuleset {
  version: string;
  default: { decision: Decision; reason: Reason };
  /** Enabled rules only, in evaluation order (priority asc, id codepoint asc). */
  rules: CompiledRule[];
  /** Non-event.* keywords read by enabled rules, de-duplicated: the keys of `facts`. */
  factKeys: string[];
}

/** Lazily computes one fact for the current event; undefined = missing. */
export type FactLookup = (keyword: string) => unknown;

export interface EngineResult {
  decision: Decision;
  reasonCodes: string[];
  matchedRules: string[];
  freeze: boolean;
}
