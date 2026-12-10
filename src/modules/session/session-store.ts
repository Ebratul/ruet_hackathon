import { SESSION_IDLE_TTL_MS, SESSION_TTL_AFTER_END_MS } from '../../config/constants.js';
import type { Session } from './session.js';

// C3: the only cross-request state; every value is one isolated night.
const sessions = new Map<string, Session>();

export function getSession(id: string): Session | undefined {
  return sessions.get(id);
}

export function putSession(s: Session): void {
  sessions.set(s.id, s);
}

export function sessionCount(): number {
  return sessions.size;
}

/** Evict nights that ended long ago (AMBIGUITY A9). */
export function evictEndedSessions(now: number): void {
  for (const [id, s] of sessions) {
    const ended = s.endedAt !== null && now - s.endedAt > SESSION_TTL_AFTER_END_MS;
    const abandoned = now - s.lastActivity > SESSION_IDLE_TTL_MS;
    if ((ended || abandoned) && s.buffer.size === 0) {
      sessions.delete(id);
    }
  }
}

setInterval(() => evictEndedSessions(performance.now()), 60_000).unref();
