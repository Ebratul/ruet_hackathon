// Suite B — metamorphic night testing. ~300 seeded valid nights, each delivered several ways; the
// responses must agree wherever the spec says the delivery pattern cannot matter (PS §6, §12).
// Reproduce one night: METAMORPHIC_SEED=<seed> METAMORPHIC_NIGHTS=1 npx vitest run tests/metamorphic
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { getSession } from '../../src/modules/session/session-store.js';
import { generateNight, Pick, rng, type Ev, type GenNight } from './night-generator.js';

const NIGHTS = Number(process.env.METAMORPHIC_NIGHTS ?? 300);
const BASE_SEED = Number(process.env.METAMORPHIC_SEED ?? 20261210);
const POOL = 12;
const ACK = '{"decision":"ACK","reason_codes":["NONE"],"matched_rules":[],"actions":[]}';
const MONEY_IN = new Set(['SALARY_CREDIT', 'REMITTANCE_IN']);
const MONEY_OUT = new Set(['TRANSFER', 'MFS_CASHOUT', 'CARD_TXN', 'BILL_PAY']);

type Prop = 'P1 ordered=waves' | 'P2 burst=one-at-a-time' | 'P3 alone=interleaved' | 'P4 resend byte-identical'
  | 'P5 run twice identical' | 'P6 ledger' | 'P7 no 5xx / ≤8s / JSON';
const PROPS: Prop[] = ['P1 ordered=waves', 'P2 burst=one-at-a-time', 'P3 alone=interleaved', 'P4 resend byte-identical',
  'P5 run twice identical', 'P6 ledger', 'P7 no 5xx / ≤8s / JSON'];

interface Failure { seed: number; events: number; detail: string }
const failures = new Map<Prop, Failure[]>(PROPS.map((p) => [p, []]));
let requests = 0;
let maxMs = 0;
let sessionCounter = 0;
/** What the reference runs actually exercised (guards against a vacuous suite). */
const seen = new Map<string, number>();
const count = (k: string) => seen.set(k, (seen.get(k) ?? 0) + 1);

let server: Server;
let base = '';

function fail(prop: Prop, n: GenNight, detail: string): void {
  failures.get(prop)!.push({ seed: n.seed, events: n.events.length + 1, detail });
}

/** One delivery; P7 is checked on every response. Returns "status body". */
async function send(n: GenNight, sid: string, ev: Ev): Promise<string> {
  const t0 = performance.now();
  const res = await fetch(`${base}/decide`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session_id: sid, ...ev }),
  });
  const raw = await res.text();
  const ms = performance.now() - t0;
  requests += 1;
  maxMs = Math.max(maxMs, ms);
  if (res.status >= 500) fail('P7 no 5xx / ≤8s / JSON', n, `seq ${ev.seq}: status ${res.status}`);
  if (ms > 8000) fail('P7 no 5xx / ≤8s / JSON', n, `seq ${ev.seq}: ${ms.toFixed(0)} ms`);
  try {
    const b: unknown = JSON.parse(raw);
    if (b === null || typeof b !== 'object' || Array.isArray(b)) throw new Error('not an object');
  } catch {
    fail('P7 no 5xx / ≤8s / JSON', n, `seq ${ev.seq}: body is not a JSON object: ${raw.slice(0, 80)}`);
  }
  return `${res.status} ${raw}`;
}

const newSid = (tag: string) => `MB-${tag}-${++sessionCounter}`;
const deliverable = (n: GenNight) => n.events.filter((e) => !n.dropped.has(e.seq));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ordered(n: GenNight, sid: string): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  out.set(1, await send(n, sid, n.start));
  for (const ev of deliverable(n)) out.set(ev.seq, await send(n, sid, ev));
  return out;
}

/** Grader-style waves: small blocks of consecutive seqs, shuffled, sent concurrently with a small stagger, plus duplicates. */
async function waves(n: GenNight, sid: string, p: Pick): Promise<{ first: Map<number, string>; dups: Array<[number, string]> }> {
  const first = new Map<number, string>();
  const dups: Array<[number, string]> = [];
  first.set(1, await send(n, sid, n.start));
  const evs = deliverable(n);
  const sent: Ev[] = [];
  for (let i = 0; i < evs.length;) {
    const block = evs.slice(i, i + p.int(1, 4));
    i += block.length;
    const order: Array<{ ev: Ev; dup: boolean }> = p.shuffle(block).map((ev) => ({ ev, dup: false }));
    if (p.chance(0.35)) order.push({ ev: p.one([...sent, ...block]), dup: true });
    const results = await Promise.all(order.map(async ({ ev, dup }, k) => {
      await sleep(k * 2);
      return { seq: ev.seq, dup, r: await send(n, sid, ev) };
    }));
    for (const x of results) {
      if (x.dup) { dups.push([x.seq, x.r]); count('duplicate in waves'); }
      else first.set(x.seq, x.r);
    }
    sent.push(...block);
  }
  return { first, dups };
}

/** Everything after SESSION_START fired at once (PS: SESSION_START always arrives alone). */
async function burst(n: GenNight, sid: string): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  out.set(1, await send(n, sid, n.start));
  const rs = await Promise.all(deliverable(n).map(async (ev) => [ev.seq, await send(n, sid, ev)] as const));
  for (const [seq, r] of rs) out.set(seq, r);
  return out;
}

/** Night X interleaved with night Y that reuses X's account ids (different balances and events). */
async function interleaved(x: GenNight, y: GenNight): Promise<Map<number, string>> {
  const sx = newSid('ix');
  const sy = newSid('iy');
  const out = new Map<number, string>();
  const [rx] = await Promise.all([send(x, sx, x.start), send(y, sy, y.start)]);
  out.set(1, rx);
  const ex = deliverable(x);
  const ey = deliverable(y);
  for (let i = 0; i < Math.max(ex.length, ey.length); i += 1) {
    const a = ex[i];
    const b = ey[i];
    const [r] = await Promise.all([a ? send(x, sx, a) : Promise.resolve(''), b ? send(y, sy, b) : Promise.resolve('')]);
    if (a) out.set(a.seq, r);
  }
  return out;
}

function compare(prop: Prop, n: GenNight, ref: Map<number, string>, got: Map<number, string>, what: string): void {
  for (const [seq, r] of ref) {
    const g = got.get(seq);
    if (g !== r) {
      fail(prop, n, `${what}: seq ${seq} differs\n  reference: ${r}\n  got:       ${g}`);
      return; // first difference is enough for this night
    }
  }
}

/** P6: an independent ledger model from the spec's mechanics (PS §6, C24–C32), driven by our decisions. */
function checkLedger(n: GenNight, sid: string, ref: Map<number, string>): void {
  const bad = (d: string) => fail('P6 ledger', n, d);
  const avail = new Map(n.openingBalances);
  const holds = new Map<number, { acct: string; amount: number; internalTo: string | null; open: boolean }>();
  const frozen = new Set<string>();
  const accounts = new Set(n.accountIds);
  let expectedTotal = [...n.openingBalances.values()].reduce((s, v) => s + v, 0);

  for (const ev of [n.start, ...n.events]) {
    const r = ref.get(ev.seq);
    if (r === undefined) continue; // dropped
    const status = Number(r.slice(0, 3));
    const raw = r.slice(4);
    if (status !== 200) { bad(`seq ${ev.seq} ${ev.type}: status ${status} ${raw}`); return; }
    const body = JSON.parse(raw) as { decision: string; reason_codes: string[]; matched_rules: string[]; actions: Array<{ type: string; account_id: string }>; balance_after?: number };
    const acct = ev.account_id as string;
    const amount = ev.amount as number;
    if (MONEY_OUT.has(ev.type)) {
      count(`decision ${body.decision}`);
      for (const c of body.reason_codes) count(`reason ${c}`);
      if (body.matched_rules.length > 0) count('rule matched');
      if (body.actions.length > 0) count('freeze');
      if (ev.rail === 'INTERNAL') count(`INTERNAL ${body.decision}`);
    }
    if (ev.type === 'ANALYST_VERDICT') {
      const h = holds.get(ev.ref_seq as number);
      count(h !== undefined && h.open ? `verdict ${String(ev.verdict)} on open hold` : 'verdict without money effect');
    }
    if (MONEY_IN.has(ev.type)) {
      if (body.decision !== 'APPROVE' || JSON.stringify(body.reason_codes) !== '["NONE"]') bad(`seq ${ev.seq}: money-in not APPROVE/NONE: ${raw}`);
      avail.set(acct, avail.get(acct)! + amount);
      expectedTotal += amount;
    } else if (MONEY_OUT.has(ev.type)) {
      const before = avail.get(acct)!;
      const internalTo = ev.type === 'TRANSFER' && ev.rail === 'INTERNAL' ? (ev.counterparty as { account_id: string }).account_id : null;
      if (frozen.has(acct)) {
        if (body.decision !== 'DECLINE' || body.reason_codes[0] !== 'ACCOUNT_FROZEN' || body.matched_rules.length > 0) bad(`seq ${ev.seq}: frozen account not declined at step 2: ${raw}`);
      } else if (before < amount) {
        if (body.decision !== 'DECLINE' || body.reason_codes[0] !== 'INSUFFICIENT_FUNDS' || body.matched_rules.length > 0) bad(`seq ${ev.seq}: available ${before} < ${amount} but not INSUFFICIENT_FUNDS: ${raw}`);
      } else {
        if (body.reason_codes.includes('INSUFFICIENT_FUNDS') || body.reason_codes.includes('ACCOUNT_FROZEN')) bad(`seq ${ev.seq}: wrong step-2/3 code: ${raw}`);
        if (body.decision === 'APPROVE') {
          avail.set(acct, before - amount);
          if (internalTo !== null && accounts.has(internalTo)) avail.set(internalTo, avail.get(internalTo)! + amount);
          else expectedTotal -= amount;
        } else if (body.decision === 'HOLD') {
          avail.set(acct, before - amount);
          holds.set(ev.seq, { acct, amount, internalTo, open: true });
        } else if (body.decision === 'DECLINE') {
          for (const a of body.actions) if (a.type === 'FREEZE') frozen.add(a.account_id);
        }
      }
      if (body.actions.length > 0 && body.decision !== 'DECLINE') bad(`seq ${ev.seq}: actions on a non-DECLINE: ${raw}`);
      if (body.balance_after !== avail.get(acct)) bad(`seq ${ev.seq}: balance_after ${body.balance_after}, model ${avail.get(acct)}`);
    } else {
      if (raw !== ACK) bad(`seq ${ev.seq} ${ev.type}: not the plain ACK: ${raw}`);
      if (ev.type === 'ANALYST_VERDICT') {
        const h = holds.get(ev.ref_seq as number);
        if (h !== undefined && h.open) {
          h.open = false;
          if (ev.verdict === 'FRAUD') avail.set(h.acct, avail.get(h.acct)! + h.amount);
          else if (h.internalTo !== null && accounts.has(h.internalTo)) avail.set(h.internalTo, avail.get(h.internalTo)! + h.amount);
          else expectedTotal -= h.amount;
        }
      }
    }
    for (const [a, v] of avail) if (v < 0) bad(`seq ${ev.seq}: account ${a} available went negative (${v})`);
  }

  // Compare the model with the server's actual state; check the money total is conserved.
  const s = getSession(sid);
  if (s === undefined) { bad('session missing after the night'); return; }
  for (const a of n.accountIds) {
    if (s.available.get(a) !== avail.get(a)) bad(`final available of ${a}: server ${s.available.get(a)}, model ${avail.get(a)}`);
    if ((s.available.get(a) ?? 0) < 0) bad(`server available of ${a} is negative`);
  }
  let serverTotal = 0;
  for (const v of s.available.values()) serverTotal += v;
  for (const h of s.holds.values()) if (h.open) serverTotal += h.amount;
  if (serverTotal !== expectedTotal) bad(`money not conserved: server total ${serverTotal}, expected ${expectedTotal}`);
}

async function runNight(i: number): Promise<void> {
  const seed = BASE_SEED + i;
  const n = generateNight(seed, { drops: i % 4 === 3 });
  const p = new Pick(rng(seed ^ 0x5eed));

  // Reference: ordered, one at a time.
  const refSid = newSid('ref');
  const ref = await ordered(n, refSid);
  checkLedger(n, refSid, ref);
  if (n.dropped.size > 0) count('night with drops');

  // P4: every delivered event resent → the stored bytes, exactly.
  for (const ev of [n.start, ...deliverable(n)]) {
    const again = await send(n, refSid, ev);
    if (again !== ref.get(ev.seq)) { fail('P4 resend byte-identical', n, `seq ${ev.seq}\n  first:  ${ref.get(ev.seq)}\n  resend: ${again}`); break; }
  }
  // A late copy of a dropped seq the night has moved past is STALE_SEQ (PS §6).
  const lastDelivered = Math.max(...ref.keys());
  for (const d of n.dropped) {
    if (d >= lastDelivered) continue;
    const ev = n.events.find((e) => e.seq === d)!;
    const late = await send(n, refSid, ev);
    if (late !== '409 {"error":"STALE_SEQ"}') fail('P4 resend byte-identical', n, `late copy of dropped seq ${d}: ${late}`);
  }

  const twice = await ordered(n, newSid('twice'));
  compare('P5 run twice identical', n, ref, twice, 'second ordered run');

  const w = await waves(n, newSid('waves'), p);
  compare('P1 ordered=waves', n, ref, w.first, 'shuffled waves');
  for (const [seq, r] of w.dups) {
    if (r !== ref.get(seq)) { fail('P4 resend byte-identical', n, `duplicate inside waves, seq ${seq}\n  reference: ${ref.get(seq)}\n  duplicate: ${r}`); break; }
  }

  const b = await burst(n, newSid('burst'));
  compare('P2 burst=one-at-a-time', n, ref, b, 'burst');

  const y = generateNight(seed + 1_000_000, { drops: false, balanceScale: 3 });
  const inter = await interleaved(n, y);
  compare('P3 alone=interleaved', n, ref, inter, 'interleaved with a night reusing the account ids');
}

beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let next = 0;
  await Promise.all(Array.from({ length: POOL }, async () => {
    while (next < NIGHTS) await runNight(next++);
  }));
  console.log(`[metamorphic] ${NIGHTS} nights, seeds ${BASE_SEED}..${BASE_SEED + NIGHTS - 1}, ${requests} requests, slowest ${maxMs.toFixed(0)} ms`);
  console.log(`[metamorphic] coverage: ${[...seen].sort().map(([k, v]) => `${k}=${v}`).join(', ')}`);
}, 600_000);
afterAll(() => { server.close(); });

describe(`Suite B: ${NIGHTS} metamorphic nights`, () => {
  for (const prop of PROPS) {
    it(prop, () => {
      const fs = failures.get(prop)!;
      if (fs.length > 0) {
        const smallest = [...fs].sort((a, b) => a.events - b.events)[0]!;
        const nights = new Set(fs.map((f) => f.seed)).size;
        console.log(`[${prop}] ${fs.length} failures in ${nights} nights; smallest: seed ${smallest.seed} (${smallest.events} events)\n${smallest.detail}`);
      }
      expect(fs.map((f) => `seed ${f.seed}: ${f.detail.split('\n')[0]}`)).toEqual([]);
    });
  }
});
