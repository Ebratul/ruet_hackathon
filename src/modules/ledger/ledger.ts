// Available-balance bookkeeping (PS §10.1, §10.3–§10.5). Synchronous only (C1).
import type { Session } from '../session/session.js';

export function availableBalance(s: Session, accountId: string): number {
  return s.available.get(accountId) ?? 0;
}

export function credit(s: Session, accountId: string, amount: number): void {
  s.available.set(accountId, availableBalance(s, accountId) + amount);
}

export function debit(s: Session, accountId: string, amount: number): void {
  s.available.set(accountId, availableBalance(s, accountId) - amount);
}

export function reserve(s: Session, seq: number, accountId: string, amount: number, internalTo: string | null): void {
  debit(s, accountId, amount);
  s.holds.set(seq, { accountId, amount, open: true, internalTo });
}

/** Applies an analyst verdict to an open hold; anything else has no money effect. */
export function resolveHold(s: Session, refSeq: number, verdict: string): void {
  const hold = s.holds.get(refSeq);
  if (hold === undefined || !hold.open) return;
  hold.open = false;
  if (verdict === 'FRAUD') credit(s, hold.accountId, hold.amount); // released
  else if (hold.internalTo !== null) credit(s, hold.internalTo, hold.amount); // captured
}

/** Returns true and consumes one slot if this Dhaka hour still has hold capacity. */
export function takeHoldCapacity(s: Session, hourKey: string): boolean {
  const used = s.holdsUsed.get(hourKey) ?? 0;
  if (used >= s.holdCapacityPerHour) return false;
  s.holdsUsed.set(hourKey, used + 1);
  return true;
}

export function isFrozen(s: Session, accountId: string): boolean {
  return s.frozen.has(accountId);
}

export function freeze(s: Session, accountId: string): void {
  s.frozen.add(accountId);
}
