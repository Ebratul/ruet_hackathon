import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileRuleset } from '../../src/modules/rules/compile.js';

const night = JSON.parse(readFileSync(new URL('../fixtures/night0.json', import.meta.url), 'utf8'));
const r1 = night.deliveries[0].event.config.rules;
const r2 = night.deliveries.find((d: { event: { seq: number } }) => d.event.seq === 5).event.rules;

const ATO02 = {
  id: 'R-ATO-02', priority: 10,
  when: { all: [
    { fact: 'f.mins_since_sim_swap', op: 'lte', value: 60 },
    { fact: 'counterparty.is_new', op: 'eq', value: true },
    { any: [
      { fact: 'event.amount', op: 'gte', value: 50000 },
      { fact: 'f.out_count_10m', op: 'gte', value: 1 },
    ] },
  ] },
  then: { decision: 'DECLINE', reason: 'ACCOUNT_TAKEOVER', freeze: true },
  stop: true,
};
const ATO03 = {
  id: 'R-ATO-03', priority: 20,
  when: { all: [
    { fact: 'f.failed_logins_45m', op: 'gte', value: 2 },
    { fact: 'f.mins_since_sim_swap', op: 'lte', value: 60 },
  ] },
  then: { decision: 'HOLD', reason: 'ACCOUNT_TAKEOVER', freeze: false },
  stop: false,
};

describe('compile — Rule Language §1.7 worked example', () => {
  it('R-1 (outcome last) compiles R-ATO-02 exactly', () => {
    expect(compileRuleset(r1).rules).toEqual([ATO02]);
  });
  it('R-2 (outcome first, reworded) compiles both rules exactly', () => {
    const rs = compileRuleset(r2);
    expect(rs.rules).toEqual([ATO02, ATO03]);
    expect(rs.factKeys.sort()).toEqual(['counterparty.is_new', 'f.failed_logins_45m', 'f.mins_since_sim_swap', 'f.out_count_10m']);
  });
});
