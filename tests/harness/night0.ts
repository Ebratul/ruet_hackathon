/**
 * Night 0 oracle harness.
 * Replays tests/fixtures/night0.json against BASE_URL in the file's delivery order, honouring waves:
 * consecutive "ooo" deliveries of the same block are sent concurrently (file order, small stagger);
 * everything else is sent one at a time. Compares status and every graded field, printing one line per
 * mismatch, a passed/total summary and p50/max latency.
 *
 * Usage: BASE_URL=http://localhost:3000 npm run harness   (FIXTURE=path to use another night file)
 */
import { readFileSync } from 'node:fs';

interface Delivery {
  event: Record<string, unknown>;
  wave: string;
  block?: number;
  status: number;
  body: Record<string, unknown>;
}

const BASE_URL = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const FIXTURE = process.env.FIXTURE ?? new URL('../fixtures/night0.json', import.meta.url).pathname;
const STAGGER_MS = 20;

const night = JSON.parse(readFileSync(FIXTURE, 'utf8')) as { night: string; deliveries: Delivery[] };
// Fresh session id per run so a long-lived server never replays an earlier run's answers.
const runSuffix = `-run${process.pid}-${Math.floor(performance.now())}`;

let passed = 0;
let total = 0;
const latencies: number[] = [];

function check(seq: unknown, field: string, expected: unknown, actual: unknown): void {
  total += 1;
  if (JSON.stringify(expected) === JSON.stringify(actual)) {
    passed += 1;
  } else {
    console.log(`  ✘ seq ${String(seq)} ${field}: expected ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`);
  }
}

async function send(d: Delivery): Promise<void> {
  const event = { ...d.event, session_id: `${String(d.event.session_id)}${runSuffix}` };
  const started = performance.now();
  let status = 0;
  let body: Record<string, unknown> = {};
  try {
    const res = await fetch(`${BASE_URL}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(8000),
    });
    status = res.status;
    body = (await res.json()) as Record<string, unknown>;
  } catch (err) {
    console.log(`  ✘ seq ${String(d.event.seq)} request failed: ${String(err)}`);
  }
  latencies.push(performance.now() - started);
  compare(d, status, body);
}

function compare(d: Delivery, status: number, body: Record<string, unknown>): void {
  const seq = d.event.seq;
  check(seq, 'status', d.status, status);
  const exp = d.body;
  if ('error' in exp) {
    check(seq, 'error', exp.error, body.error);
    return;
  }
  for (const field of ['decision', 'reason_codes', 'matched_rules', 'actions']) {
    check(seq, field, exp[field], body[field]);
  }
  if ('balance_after' in exp) check(seq, 'balance_after', exp.balance_after, body.balance_after);
  const expFacts = (exp.facts ?? {}) as Record<string, unknown>;
  const gotFacts = (body.facts ?? {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(expFacts)) check(seq, `facts.${k}`, v, gotFacts[k] ?? null);
  for (const k of Object.keys(gotFacts)) {
    if (!(k in expFacts)) console.log(`  ⚠ seq ${String(seq)} extra fact ${k}=${JSON.stringify(gotFacts[k])}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  console.log(`Night ${night.night} → ${BASE_URL}`);
  const ds = night.deliveries;
  for (let i = 0; i < ds.length; ) {
    const d = ds[i]!;
    if (d.wave === 'ooo') {
      const group: Delivery[] = [];
      while (i < ds.length && ds[i]!.wave === 'ooo' && ds[i]!.block === d.block) group.push(ds[i++]!);
      await Promise.all(group.map(async (g, k) => { await sleep(k * STAGGER_MS); await send(g); }));
    } else {
      await send(d);
      i += 1;
    }
  }
  const sorted = [...latencies].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const max = sorted[sorted.length - 1] ?? 0;
  console.log(`RESULT ${passed}/${total} checks passed · /decide p50 ${p50.toFixed(0)} ms · max ${max.toFixed(0)} ms`);
  process.exitCode = passed === total ? 0 : 1;
}

void main();
