// Hidden-night style scenarios over real HTTP (docs/problem-analysis.md §5). Expected values come from the docs.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

let server: Server;
let base = '';
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });

let sessionCounter = 0;
const customer = (id: string) => ({ id, segment: 'SALARIED', age_band: '26-35', account_age_days: 900, last_active_days: 1, avg_monthly_out: 20000, home_geo: 'Rajshahi' });
const ts = (min: number) => `2026-12-10T${String(22 + Math.floor((30 + min) / 60)).padStart(2, '0')}:${String((30 + min) % 60).padStart(2, '0')}:00+06:00`;

async function post(body: unknown): Promise<{ status: number; body: Record<string, unknown>; raw: string }> {
  const res = await fetch(`${base}/decide`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const raw = await res.text();
  return { status: res.status, body: JSON.parse(raw) as Record<string, unknown>, raw };
}

function night(opts: { balances?: Record<string, number>; rules?: unknown[]; capacity?: number; gap?: number } = {}) {
  const sid = `T-${++sessionCounter}`;
  const balances = opts.balances ?? { 'A-1': 100000 };
  const start = {
    session_id: sid, seq: 1, type: 'SESSION_START', ts: ts(0), received_at: ts(0),
    config: {
      night_start: ts(0), night_end: '2026-12-11T04:00:00+06:00',
      hold_capacity_per_hour: opts.capacity ?? 5, gap_timeout_ms: opts.gap ?? 300,
      accounts: Object.entries(balances).map(([a, b]) => ({ account_id: a, customer_id: `C-${a.slice(2)}`, balance: b })),
      rules: { version: 'T', default: { decision: 'APPROVE', reason: 'NONE' }, rules: opts.rules ?? [] },
    },
  };
  const ev = (seq: number, type: string, fields: Record<string, unknown> = {}) =>
    ({ session_id: sid, seq, type, ts: ts(seq), received_at: ts(seq), ...fields });
  const transfer = (seq: number, amount: number, extra: Record<string, unknown> = {}) => ev(seq, 'TRANSFER', {
    customer: customer('C-1'), account_id: 'A-1', amount, rail: 'NPSB', device_id: 'D-1', geo: 'Dhaka',
    counterparty: { account_id: 'X-9', bank: 'B', name: 'N', first_seen: null }, ...extra,
  });
  return { sid, start, ev, transfer };
}

describe('validation', () => {
  it('every 400 code', async () => {
    const n = night();
    expect((await post('[1,2]')).body).toEqual({ error: 'MALFORMED_JSON' });
    expect((await post('nope')).body).toEqual({ error: 'MALFORMED_JSON' });
    expect((await post(n.ev(2, 'LOGIN'))).body).toEqual({ error: 'MISSING_FIELD' }); // missing customer (checked before session)
    expect((await post({ ...n.ev(2, 'SIM_SWAP', { customer: customer('C-1') }) })).body).toEqual({ error: 'UNKNOWN_SESSION' });
    await post(n.start);
    expect((await post(n.ev(2, 'WIRE'))).body).toEqual({ error: 'UNKNOWN_TYPE' });
    expect((await post(n.transfer(2, -5))).body).toEqual({ error: 'INVALID_FIELD' });
    expect((await post(n.transfer(2, 1.5))).body).toEqual({ error: 'INVALID_FIELD' });
    expect((await post(n.transfer(2, 5, { rail: 'SWIFT' }))).body).toEqual({ error: 'INVALID_FIELD' });
    expect((await post({ ...n.transfer(2, 5), ts: '2026-12-10 22:40:00' })).body).toEqual({ error: 'INVALID_FIELD' });
    expect((await post({ ...n.transfer(2, 5), received_at: '2026-12-10T22:31:59+06:00' })).body).toEqual({ error: 'INVALID_FIELD' }); // received before it happened
    expect((await post(n.transfer(2, 5, { amount: null }))).body).toEqual({ error: 'MISSING_FIELD' });
    expect((await post(n.transfer(2, 5, { account_id: 'A-404' }))).body).toEqual({ error: 'UNKNOWN_ACCOUNT' });
    expect((await post(n.transfer(2, 5, { rail: 'INTERNAL', counterparty: { account_id: 'A-404', bank: 'B', name: 'N', first_seen: null } }))).body).toEqual({ error: 'UNKNOWN_ACCOUNT' });
    // memo null and first_seen null are valid; the 400s above did not take seq 2's turn.
    const ok = await post(n.transfer(2, 5, { memo: null }));
    expect(ok.status).toBe(200);
    expect(ok.body.decision).toBe('APPROVE');
  });
});

describe('ordering, gaps and duplicates', () => {
  it('buffers early seqs and processes in seq order', async () => {
    const n = night({ balances: { 'A-1': 100 } });
    await post(n.start);
    const [r3, r2] = await Promise.all([post(n.transfer(3, 80)), (async () => { await new Promise((r) => setTimeout(r, 50)); return post(n.transfer(2, 60)); })()]);
    expect(r2.body.decision).toBe('APPROVE');
    expect(r3.body.reason_codes).toEqual(['INSUFFICIENT_FUNDS']); // 100-60 = 40 < 80, because 2 ran first
  });
  it('gives up a lost seq after the gap timeout; its late copy is STALE_SEQ', async () => {
    const n = night({ gap: 200 });
    await post(n.start);
    const t0 = performance.now();
    const r3 = await post(n.transfer(3, 10));
    expect(r3.status).toBe(200);
    expect(performance.now() - t0).toBeGreaterThanOrEqual(190);
    expect((await post(n.transfer(2, 10))).body).toEqual({ error: 'STALE_SEQ' });
  });
  it('many separate gaps are given up together: no answer waits much more than one gap timeout', async () => {
    const n = night({ gap: 300 });
    await post(n.start);
    await post(n.transfer(2, 10));
    const t0 = performance.now();
    // 4, 6, 8, 10, 12 are lost; sequential timers would make seq 13 wait 6 × 300 ms.
    const sent = [3, 5, 7, 9, 11, 13].map(async (q) => {
      const r = await post(n.transfer(q, 10));
      return { q, status: r.status, ms: performance.now() - t0 };
    });
    const got = await Promise.all(sent);
    for (const g of got) {
      expect(g.status).toBe(200);
      expect(g.ms).toBeLessThan(700);
    }
    for (const q of [4, 6, 8, 10, 12]) expect((await post(n.transfer(q, 10))).body).toEqual({ error: 'STALE_SEQ' });
  });
  it('a gap that appears later gets its own full timeout', async () => {
    const n = night({ balances: { 'A-1': 100 }, gap: 400 });
    await post(n.start);
    const r3 = post(n.transfer(3, 10)); // gap at 2 visible from now
    await new Promise((r) => setTimeout(r, 250));
    const r5 = post(n.transfer(5, 10)); // gap at 4 visible from now (+250 ms)
    await new Promise((r) => setTimeout(r, 300)); // t≈550: 2 given up at 400; 4 still inside its window
    const r4 = await post(n.transfer(4, 10));
    expect(r4.status).toBe(200);
    expect((await r3).status).toBe(200);
    expect((await r5).status).toBe(200);
    expect((await post(n.transfer(2, 10))).body).toEqual({ error: 'STALE_SEQ' });
  });
  it('a gap filled just before the timeout is processed in order (no give-up)', async () => {
    const n = night({ balances: { 'A-1': 100 }, gap: 400 });
    await post(n.start);
    const late3 = post(n.transfer(3, 80));
    await new Promise((r) => setTimeout(r, 300)); // < gap_timeout_ms
    const r2 = await post(n.transfer(2, 60));
    const r3 = await late3;
    expect(r2.body.decision).toBe('APPROVE');
    expect(r3.body.reason_codes).toEqual(['INSUFFICIENT_FUNDS']);
  });
  it('a duplicate of a still-buffered seq waits and gets the same answer', async () => {
    const n = night({ gap: 300 });
    await post(n.start);
    const [a, b] = await Promise.all([post(n.transfer(3, 10)), post(n.transfer(3, 10))]);
    expect(a.raw).toBe(b.raw);
    expect((await post(n.transfer(3, 11))).body).toEqual({ error: 'PAYLOAD_MISMATCH' });
  });
  it('several nights in parallel with ~30-request bursts stay fast and correct', async () => {
    const nights = Array.from({ length: 6 }, () => night({ balances: { 'A-1': 5000 } }));
    await Promise.all(nights.map((n) => post(n.start)));
    const t0 = performance.now();
    const results = await Promise.all(nights.map((n) => Promise.all(Array.from({ length: 30 }, (_, i) => post(n.transfer(i + 2, 500))))));
    expect(performance.now() - t0).toBeLessThan(3000);
    for (const rs of results) expect(rs.filter((r) => r.body.decision === 'APPROVE')).toHaveLength(10);
  });
  it('duplicate replays the first answer byte-for-byte even after a rules change; mismatch is 409', async () => {
    const n = night();
    await post(n.start);
    const first = await post(n.transfer(2, 1000));
    await post(n.ev(3, 'RULES_UPDATE', { rules: { version: 'X', default: { decision: 'DECLINE', reason: 'MULE_ACTIVITY' }, rules: [] } }));
    const dup = await post(n.transfer(2, 1000));
    expect(dup.raw).toBe(first.raw);
    expect((await post(n.transfer(2, 999))).body).toEqual({ error: 'PAYLOAD_MISMATCH' });
    expect((await post(n.transfer(4, 1))).body.decision).toBe('DECLINE'); // new ruleset is live for new events
  });
});

describe('concurrency, isolation, ledger', () => {
  it('30 concurrent withdrawals never overdraw', async () => {
    const n = night({ balances: { 'A-1': 10000 } });
    await post(n.start);
    const rs = await Promise.all(Array.from({ length: 30 }, (_, i) => post(n.transfer(i + 2, 1000))));
    const approved = rs.filter((r) => r.body.decision === 'APPROVE').length;
    expect(approved).toBe(10);
    expect(Math.min(...rs.map((r) => r.body.balance_after as number))).toBe(0);
  });
  it('two nights with the same account ids are isolated', async () => {
    const a = night({ balances: { 'A-1': 500 } });
    const b = night({ balances: { 'A-1': 50 } });
    await post(a.start); await post(b.start);
    const [ra, rb] = await Promise.all([post(a.transfer(2, 100)), post(b.transfer(2, 100))]);
    expect(ra.body.balance_after).toBe(400);
    expect(rb.body.reason_codes).toEqual(['INSUFFICIENT_FUNDS']);
  });
  it('hold reserves; FRAUD releases; LEGIT on INTERNAL credits the receiver; capacity exhausted ⇒ APPROVE', async () => {
    const holdAll = [{ id: 'H', priority: 1, enabled: true, text: 'If the amount is at least 1 Taka, hold it for the analysts as an account takeover, and keep checking the rest.' }];
    const n = night({ balances: { 'A-1': 1000, 'A-2': 0 }, rules: holdAll, capacity: 2 });
    await post(n.start);
    const h1 = await post(n.transfer(2, 100));
    expect([h1.body.decision, h1.body.balance_after]).toEqual(['HOLD', 900]);
    const h2 = await post(n.transfer(3, 200, { rail: 'INTERNAL', counterparty: { account_id: 'A-2', bank: 'BCB', name: 'Two', first_seen: null } }));
    expect([h2.body.decision, h2.body.balance_after]).toEqual(['HOLD', 700]);
    const h3 = await post(n.transfer(4, 50));
    expect([h3.body.decision, h3.body.reason_codes, h3.body.matched_rules, h3.body.balance_after]).toEqual(['APPROVE', ['HOLD_CAPACITY_EXCEEDED'], ['H'], 650]);
    await post(n.ev(5, 'ANALYST_VERDICT', { ref_seq: 2, verdict: 'FRAUD' }));
    await post(n.ev(6, 'ANALYST_VERDICT', { ref_seq: 3, verdict: 'LEGIT' }));
    await post(n.ev(7, 'ANALYST_VERDICT', { ref_seq: 2, verdict: 'LEGIT' })); // already resolved: no effect
    const credit = await post(n.ev(8, 'SALARY_CREDIT', { customer: customer('C-2'), account_id: 'A-2', amount: 1, source: 'Co' }));
    expect(credit.body.balance_after).toBe(201);
    const after = await post(n.ev(9, 'SALARY_CREDIT', { customer: customer('C-1'), account_id: 'A-1', amount: 0 + 1, source: 'Co' }));
    expect(after.body.balance_after).toBe(751); // 650 + 100 released + 1
  });
  it('freeze then ACCOUNT_FROZEN; credits still land; confirmed_fraud after a FRAUD verdict', async () => {
    const rules = [
      { id: 'F', priority: 1, enabled: true, text: 'If the bank\'s analysts have confirmed this payee as a fraudster, decline it as mule activity, freeze the account, and don\'t check any further rules.' },
    ];
    const n = night({ rules });
    await post(n.start);
    const t2 = await post(n.transfer(2, 10));
    expect(t2.body.facts).toEqual({ 'counterparty.confirmed_fraud': false });
    await post(n.ev(3, 'ANALYST_VERDICT', { ref_seq: 2, verdict: 'FRAUD' })); // approved transfer: payee still marked
    const t4 = await post(n.transfer(4, 10));
    expect([t4.body.decision, t4.body.actions]).toEqual(['DECLINE', [{ type: 'FREEZE', account_id: 'A-1' }]]);
    const t5 = await post(n.transfer(5, 10, { counterparty: { account_id: 'X-1', bank: 'B', name: 'N', first_seen: '2026-01-01' } }));
    expect([t5.body.decision, t5.body.reason_codes, t5.body.matched_rules]).toEqual(['DECLINE', ['ACCOUNT_FROZEN'], []]);
    const c = await post(n.ev(6, 'REMITTANCE_IN', { customer: customer('C-1'), account_id: 'A-1', amount: 5, source_country: 'AE' }));
    expect([c.body.decision, c.body.balance_after]).toEqual(['APPROVE', 99995]);
  });
});
