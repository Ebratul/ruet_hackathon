// Suite A — rule-language corpus. Texts and expected trees in tests/fixtures/rule-corpus.json were written
// by an independent author from the official PDFs only (never from our compiler or its output).
// Comparison is structural after rewrites that cannot change any decision or any echoed fact:
//   - all-inside-all / any-inside-any flattened; a one-child all/any is its child; not(not x) is x;
//   - children of all/any compared as a set (evaluation order does not change the result);
//   - is_missing ignores its value (RL: "value ignored");
//   - a fact the keyword table does not define is one "unknown" missing fact (op/value irrelevant: always false).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileRule } from '../../src/modules/rules/compile.js';

interface Case {
  id: string;
  category: string;
  text: string;
  expected: { when: unknown; then: { decision: string; reason: string; freeze?: boolean }; stop: boolean };
}

const CASES = JSON.parse(readFileSync(new URL('../fixtures/rule-corpus.json', import.meta.url), 'utf8')) as Case[];

type Node = Record<string, unknown>;

function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Node)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

export function normalize(c: unknown): unknown {
  const n = c as Node;
  for (const kind of ['all', 'any'] as const) {
    if (Array.isArray(n[kind])) {
      const kids = (n[kind] as unknown[]).map(normalize).flatMap((k) => {
        const kn = k as Node;
        return Array.isArray(kn[kind]) ? (kn[kind] as unknown[]) : [k];
      });
      if (kids.length === 1) return kids[0];
      return { [kind]: kids.sort((a, b) => (canon(a) < canon(b) ? -1 : canon(a) > canon(b) ? 1 : 0)) };
    }
  }
  if ('not' in n) {
    const inner = normalize(n.not) as Node;
    return 'not' in inner ? inner.not : { not: inner };
  }
  const fact = String(n.fact);
  if (n.op === 'is_missing') return { fact: fact.startsWith('unknown') ? 'unknown' : fact, op: 'is_missing' };
  if (fact.startsWith('unknown')) return { fact: 'unknown' };
  return { fact, op: n.op, value: n.value };
}

describe(`Suite A: rule-language corpus (${CASES.length} independent cases)`, () => {
  it.each(CASES.map((c) => [`${c.id} [${c.category}]`, c] as const))('%s', (_name, c) => {
    const r = compileRule({ id: c.id, priority: 1, enabled: true, text: c.text });
    expect(normalize(r.when)).toEqual(normalize(c.expected.when));
    expect(r.then).toEqual({ decision: c.expected.then.decision, reason: c.expected.then.reason, freeze: c.expected.then.freeze ?? false });
    expect(r.stop).toBe(c.expected.stop);
  });
});
