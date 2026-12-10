// Robustness: mutated events must never produce a 500, a non-JSON body or a hang (PS §5.1).
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { readFileSync } from 'node:fs';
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

const night = JSON.parse(readFileSync(new URL('../fixtures/night0.json', import.meta.url), 'utf8'));
const events: Record<string, unknown>[] = night.deliveries.map((d: { event: Record<string, unknown> }) => d.event);
const WEIRD: unknown[] = [null, 0, -1, 1.5, '', 'x', true, [], {}, [1], { a: 1 }, 2 ** 60, '2026-13-40T99:99:99+06:00'];

let seed = 7;
const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n; };

function mutate(e: Record<string, unknown>): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(e)) as Record<string, unknown>;
  const keys = Object.keys(copy);
  const k = keys[rand(keys.length)]!;
  const v = copy[k];
  if (v !== null && typeof v === 'object' && !Array.isArray(v) && rand(2) === 0) {
    const inner = v as Record<string, unknown>;
    const ik = Object.keys(inner);
    if (ik.length > 0) inner[ik[rand(ik.length)]!] = WEIRD[rand(WEIRD.length)];
  } else if (rand(4) === 0) {
    delete copy[k];
  } else {
    copy[k] = WEIRD[rand(WEIRD.length)];
  }
  return copy;
}

describe('fuzz', () => {
  it('400 mutated events: always JSON, never 5xx, always < 8 s', async () => {
    const sid = 'FUZZ-1';
    const start = { ...events[0]!, session_id: sid };
    expect((await fetch(`${base}/decide`, { method: 'POST', body: JSON.stringify(start) })).status).toBe(200);
    for (let i = 0; i < 400; i += 1) {
      const src = { ...events[1 + rand(events.length - 1)]!, session_id: sid, seq: 100 + i };
      const res = await fetch(`${base}/decide`, { method: 'POST', body: JSON.stringify(mutate(src)), signal: AbortSignal.timeout(8000) });
      expect(res.status).toBeLessThan(500);
      const body = JSON.parse(await res.text()) as Record<string, unknown>;
      expect(typeof body).toBe('object');
    }
  }, 60_000);
});
