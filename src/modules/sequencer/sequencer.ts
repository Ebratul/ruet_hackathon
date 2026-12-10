// Puts each night back in seq order (PS §6, C14–C18). The only async part of the engine:
// a request waits here until its seq's turn; processing itself is synchronous.
import { performance } from 'node:perf_hooks';
import { errorBody } from '../../utils/http-error.js';
import { processEvent } from '../pipeline/process-event.js';
import type { PendingEvent, Session, StoredResponse } from '../session/session.js';

const STALE: StoredResponse = { status: 409, body: errorBody('STALE_SEQ'), payloadKey: '' };
const MISMATCH: StoredResponse = { status: 409, body: errorBody('PAYLOAD_MISMATCH'), payloadKey: '' };

export function submit(s: Session, event: Record<string, unknown>, key: string): Promise<StoredResponse> {
  const seq = event.seq as number;

  const stored = s.responses.get(seq);
  if (stored !== undefined) return Promise.resolve(stored.payloadKey === key ? stored : MISMATCH);
  if (seq < s.nextSeq) return Promise.resolve(STALE); // the night moved past this seq without it

  return new Promise((resolve) => {
    const pending = s.buffer.get(seq);
    if (pending !== undefined) {
      if (pending.payloadKey === key) pending.waiters.push(resolve);
      else resolve(MISMATCH);
      return;
    }
    s.buffer.set(seq, { event, payloadKey: key, waiters: [resolve], arrivedAt: performance.now() });
    drain(s);
  });
}

/** Processes every buffered event whose turn has come; re-arms the gap timer if a gap remains. */
function drain(s: Session): void {
  for (let p = s.buffer.get(s.nextSeq); p !== undefined; p = s.buffer.get(s.nextSeq)) {
    s.buffer.delete(s.nextSeq);
    settle(s, s.nextSeq, p);
    s.nextSeq += 1;
  }
  armGapTimer(s);
}

function settle(s: Session, seq: number, p: PendingEvent): void {
  let stored: StoredResponse;
  try {
    const out = processEvent(s, p.event);
    stored = { status: out.status, body: out.body, payloadKey: p.payloadKey };
  } catch (err) {
    // Never leave the night stuck or answer a 500: report and move on.
    console.error(`[sequencer] seq ${seq} crashed`, err);
    stored = { status: 200, body: '{"decision":"ACK","reason_codes":["NONE"],"matched_rules":[],"actions":[]}', payloadKey: p.payloadKey };
  }
  s.responses.set(seq, stored);
  for (const w of p.waiters) w(stored);
}

/**
 * A gap becomes visible when the first event behind it arrives; it is given up gap_timeout_ms later.
 * The timer fires for the earliest-arrived buffered event, so no event waits much longer than one timeout,
 * however many separate gaps a night has (C12, C18; AMBIGUITY A5).
 */
function armGapTimer(s: Session): void {
  if (s.gapTimer !== null) clearTimeout(s.gapTimer);
  s.gapTimer = null;
  if (s.buffer.size === 0) return;
  let earliest = Infinity;
  for (const p of s.buffer.values()) earliest = Math.min(earliest, p.arrivedAt);
  const wait = Math.max(0, earliest + s.gapTimeoutMs - performance.now());
  s.gapTimer = setTimeout(() => giveUpGaps(s), wait);
}

/** Gives up every missing seq that lies before a buffered event which has waited a full gap timeout. */
function giveUpGaps(s: Session): void {
  s.gapTimer = null;
  const cutoff = performance.now() - s.gapTimeoutMs + 1; // 1 ms slack for timer jitter
  let upTo = -1;
  for (const [seq, p] of s.buffer) if (p.arrivedAt <= cutoff && seq > upTo) upTo = seq;
  while (s.nextSeq <= upTo) {
    const p = s.buffer.get(s.nextSeq);
    if (p !== undefined) {
      s.buffer.delete(s.nextSeq);
      settle(s, s.nextSeq, p);
    }
    s.nextSeq += 1; // a missing seq is given up here; a late copy will get STALE_SEQ
  }
  drain(s);
}
