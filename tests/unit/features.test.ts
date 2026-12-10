import { describe, expect, it } from 'vitest';
import { computeFeature } from '../../src/modules/features/feature-engine.js';
import { FEATURES } from '../../src/modules/features/feature-table.js';
import type { HistoryEvent } from '../../src/modules/session/session.js';

const T0 = 1_000_000;
let seq = 0;
const ev = (type: string, minutesAgo: number, extra: Record<string, unknown>, secondsAgo = 0): HistoryEvent => ({
  seq: ++seq, type, t: T0 - minutesAgo * 60 - secondsAgo, event: { type, customer: { id: 'C-1' }, ...extra },
});
const now = (type: string, extra: Record<string, unknown>): HistoryEvent => ({ seq: 999, type, t: T0, event: { type, customer: { id: 'C-1' }, ...extra } });
const f = (k: string, h: HistoryEvent[], c: HistoryEvent) => computeFeature(FEATURES[k]!, h, c);

describe('feature engine — RL §1.6', () => {
  it('window includes exactly W minutes, excludes W minutes + 1 s', () => {
    const h = [ev('TRANSFER', 10, { account_id: 'A' }), ev('TRANSFER', 10, { account_id: 'A' }, 1)];
    expect(f('f.out_count_10m', h, now('TRANSFER', { account_id: 'A' }))).toBe(1);
  });
  it('key must match; other accounts never count', () => {
    const h = [ev('CARD_TXN', 1, { account_id: 'B', card_id: 'K' }), ev('BILL_PAY', 1, { account_id: 'A' })];
    expect(f('f.out_count_10m', h, now('TRANSFER', { account_id: 'A' }))).toBe(1);
  });
  it('missing key on the current event ⇒ missing', () => {
    expect(f('f.card_30m', [], now('TRANSFER', { account_id: 'A' }))).toBeUndefined();
    expect(f('f.dev_big_60m', [], now('MFS_CASHOUT', { account_id: 'A' }))).toBeUndefined();
  });
  it('past events without the key never count (cash-outs have no device)', () => {
    const h = [ev('MFS_CASHOUT', 5, { account_id: 'A', amount: 50000 }), ev('TRANSFER', 5, { account_id: 'A', device_id: 'D', amount: 10000 }), ev('TRANSFER', 5, { account_id: 'A', device_id: 'D', amount: 9999 })];
    expect(f('f.dev_big_60m', h, now('TRANSFER', { account_id: 'A', device_id: 'D' }))).toBe(1);
  });
  it('include-current features count the current event', () => {
    const h = [ev('TRANSFER', 5, { account_id: 'A1', counterparty: { account_id: 'P' } })];
    const c = now('TRANSFER', { account_id: 'A2', counterparty: { account_id: 'P' } });
    expect(f('f.senders_15m', h, c)).toBe(2);
    expect(f('f.senders_to_cp_60m', h, c)).toBe(2);
    expect(f('f.payers_60m', h, c)).toBe(1);
    expect(f('f.out_sum_30m_inc', [ev('BILL_PAY', 3, { account_id: 'A', amount: 100 })], now('TRANSFER', { account_id: 'A', amount: 50 }))).toBe(150);
    expect(f('f.out_sum_30m', [ev('BILL_PAY', 3, { account_id: 'A', amount: 100 })], now('TRANSFER', { account_id: 'A', amount: 50 }))).toBe(100);
  });
  it('agents_90m: current counts only if it is a cash-out', () => {
    const h = [ev('MFS_CASHOUT', 80, { account_id: 'A', agent_id: 'G1' }), ev('MFS_CASHOUT', 10, { account_id: 'A', agent_id: 'G1' })];
    expect(f('f.agents_90m', h, now('MFS_CASHOUT', { account_id: 'A', agent_id: 'G2' }))).toBe(2);
    expect(f('f.agents_90m', h, now('TRANSFER', { account_id: 'A' }))).toBe(1);
  });
  it('max: missing if none; card_max_120m includes current', () => {
    expect(f('f.card_max_30m', [], now('CARD_TXN', { account_id: 'A', card_id: 'K', amount: 70 }))).toBeUndefined();
    expect(f('f.card_max_120m', [], now('CARD_TXN', { account_id: 'A', card_id: 'K', amount: 70 }))).toBe(70);
  });
  it('mins since: floor of whole minutes; latest memo is the latest event only', () => {
    const h = [ev('SIM_SWAP', 15, {}, 59)];
    expect(f('f.mins_since_sim_swap', h, now('TRANSFER', { account_id: 'A' }))).toBe(15);
    const m = [ev('TRANSFER', 9, { account_id: 'A', memo: 'old' }), ev('TRANSFER', 5, { account_id: 'A' })];
    expect(f('f.last_memo', m, now('TRANSFER', { account_id: 'A' }))).toBeUndefined();
    expect(f('f.last_memo', [ev('TRANSFER', 5, { account_id: 'A', memo: '' })], now('TRANSFER', { account_id: 'A' }))).toBe('');
  });
  it('failed logins count only success === false, keyed by customer', () => {
    const h = [ev('LOGIN', 40, { success: false }), ev('LOGIN', 20, { success: true }), ev('LOGIN', 46, { success: false })];
    expect(f('f.failed_logins_45m', h, now('TRANSFER', { account_id: 'A' }))).toBe(1);
    expect(f('f.mins_since_login', h, now('TRANSFER', { account_id: 'A' }))).toBe(20);
  });
  it('out_new_sum_90m sums transfers to never-paid payees only', () => {
    const h = [ev('TRANSFER', 30, { account_id: 'A', amount: 100, counterparty: { first_seen: null } }), ev('TRANSFER', 30, { account_id: 'A', amount: 7, counterparty: { first_seen: '2026-01-01' } })];
    expect(f('f.out_new_sum_90m', h, now('TRANSFER', { account_id: 'A' }))).toBe(100);
  });
  it('the table has 49 feature keywords', () => {
    expect(Object.keys(FEATURES)).toHaveLength(49);
  });
});
