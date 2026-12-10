import { describe, expect, it } from 'vitest';
import { evalCondition, evalLeaf, runRuleset } from '../../src/modules/rules/evaluate.js';
import type { CompiledRuleset } from '../../src/modules/rules/types.js';

describe('evalLeaf — RL §1.4', () => {
  it('neq and not_in are false on a missing fact', () => {
    expect(evalLeaf(undefined, 'neq', 'x')).toBe(false);
    expect(evalLeaf(undefined, 'not_in', ['x'])).toBe(false);
    expect(evalLeaf(null, 'neq', 'x')).toBe(false);
  });
  it('a surrounding not turns that false into true', () => {
    expect(evalCondition({ not: { fact: 'f', op: 'neq', value: 'x' } }, () => undefined)).toBe(true);
  });
  it('booleans are not numbers', () => {
    expect(evalLeaf(true, 'eq', 1)).toBe(false);
    expect(evalLeaf(true, 'neq', 1)).toBe(false);
    expect(evalLeaf(1, 'in', [true])).toBe(false);
    expect(evalLeaf('7000', 'gte', 5)).toBe(false);
  });
  it('contains_any: NFC + lower-case on both sides, Bangla, empty string, non-string', () => {
    expect(evalLeaf('Invest BONUS now', 'contains_any', ['bonus'])).toBe(true);
    expect(evalLeaf('জরুরি টাকা পাঠান', 'contains_any', ['টাকা'])).toBe(true);
    expect(evalLeaf('é', 'contains_any', ['é'])).toBe(true);
    expect(evalLeaf('anything', 'contains_any', [''])).toBe(true);
    expect(evalLeaf('', 'contains_any', [''])).toBe(true);
    expect(evalLeaf(5, 'contains_any', ['5'])).toBe(false);
    expect(evalLeaf('abc', 'contains_any', [])).toBe(false);
  });
  it('empty lists and groups', () => {
    expect(evalLeaf('a', 'in', [])).toBe(false);
    expect(evalLeaf('a', 'not_in', [])).toBe(true);
    expect(evalCondition({ all: [] }, () => undefined)).toBe(true);
    expect(evalCondition({ any: [] }, () => undefined)).toBe(false);
  });
  it('is_missing and present empty string', () => {
    expect(evalLeaf(undefined, 'is_missing', null)).toBe(true);
    expect(evalLeaf(null, 'is_missing', null)).toBe(true);
    expect(evalLeaf('', 'is_missing', null)).toBe(false);
    expect(evalLeaf('', 'eq', '')).toBe(true);
  });
  it('strings compare exactly', () => {
    expect(evalLeaf('Cash', 'eq', 'cash')).toBe(false);
    expect(evalLeaf('Cash ', 'eq', 'Cash')).toBe(false);
  });
});

describe('runRuleset — order, stop, severity, default', () => {
  const rule = (id: string, decision: 'APPROVE' | 'HOLD' | 'DECLINE', reason: string, stop: boolean, freeze = false) => ({
    id, priority: 1, when: { all: [] }, then: { decision, reason: reason as never, freeze }, stop,
  });
  const rs = (rules: ReturnType<typeof rule>[]): CompiledRuleset => ({
    version: 'v', default: { decision: 'APPROVE', reason: 'NONE' }, rules, factKeys: [],
  });
  it('default when nothing matches', () => {
    const r = runRuleset({ ...rs([]), default: { decision: 'HOLD', reason: 'MULE_ACTIVITY' } }, () => undefined);
    expect(r).toEqual({ decision: 'HOLD', reasonCodes: ['MULE_ACTIVITY'], matchedRules: [], freeze: false });
  });
  it('most severe wins, reasons in order, de-duplicated', () => {
    const r = runRuleset(rs([rule('A', 'HOLD', 'ACCOUNT_TAKEOVER', false), rule('B', 'DECLINE', 'MULE_ACTIVITY', false), rule('C', 'HOLD', 'ACCOUNT_TAKEOVER', false)]), () => undefined);
    expect(r).toEqual({ decision: 'DECLINE', reasonCodes: ['ACCOUNT_TAKEOVER', 'MULE_ACTIVITY'], matchedRules: ['A', 'B', 'C'], freeze: false });
  });
  it('stop ends evaluation; NONE dropped next to a fraud code', () => {
    const r = runRuleset(rs([rule('A', 'APPROVE', 'NONE', false), rule('B', 'HOLD', 'CARD_TESTING', true), rule('C', 'DECLINE', 'MULE_ACTIVITY', false, true)]), () => undefined);
    expect(r).toEqual({ decision: 'HOLD', reasonCodes: ['CARD_TESTING'], matchedRules: ['A', 'B'], freeze: false });
  });
  it('freeze only from a matched DECLINE rule with freeze', () => {
    const r = runRuleset(rs([rule('A', 'DECLINE', 'MULE_ACTIVITY', false, false), rule('B', 'DECLINE', 'MULE_ACTIVITY', false, true)]), () => undefined);
    expect(r.freeze).toBe(true);
  });
});
