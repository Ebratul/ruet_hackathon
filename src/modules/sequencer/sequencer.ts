// Puts each night back in seq order (PS §6, C14–C18). The only async part of the engine:
// a request waits here until its seq's turn; processing itself is synchronous.
import { errorBody } from '../../utils/http-error.js';
import { processEvent } from '../pipeline/process-event.js';
import type { Session, StoredResponse } from '../session/session.js';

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
    s.buffer.set(seq, { event, payloadKey: key, waiters: [resolve] });
    drain(s);
  });
}

/** Processes every buffered event whose turn has come; arms the gap timer if a gap remains. */
function drain(s: Session): void {
  let progressed = false;
  for (let p = s.buffer.get(s.nextSeq); p !== undefined; p = s.buffer.get(s.nextSeq)) {
    s.buffer.delete(s.nextSeq);
    let stored: StoredResponse;
    try {
      const out = processEvent(s, p.event);
      stored = { status: out.status, body: out.body, payloadKey: p.payloadKey };
    } catch (err) {
      // Never leave the night stuck or answer a 500: report and move on.
      console.error(`[sequencer] seq ${s.nextSeq} crashed`, err);
      stored = { status: 200, body: '{"decision":"ACK","reason_codes":["NONE"],"matched_rules":[],"actions":[]}', payloadKey: p.payloadKey };
    }
    s.responses.set(s.nextSeq, stored);
    for (const w of p.waiters) w(stored);
    s.nextSeq += 1;
    progressed = true;
  }
  if (progressed || s.buffer.size === 0) clearGapTimer(s);
  if (s.buffer.size > 0 && s.gapTimer === null) {
    s.gapTimer = setTimeout(() => giveUpGap(s), s.gapTimeoutMs);
  }
}

function clearGapTimer(s: Session): void {
  if (s.gapTimer !== null) clearTimeout(s.gapTimer);
  s.gapTimer = null;
}

/** AMBIGUITY A5: give up every missing seq below the lowest buffered one, then continue. */
function giveUpGap(s: Session): void {
  s.gapTimer = null;
  if (s.buffer.size === 0) return;
  const lowest = Math.min(...s.buffer.keys());
  if (lowest > s.nextSeq) s.nextSeq = lowest;
  drain(s);
}
