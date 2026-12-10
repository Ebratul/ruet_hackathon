// C4: the only place that turns timestamps into numbers. Every timestamp is "YYYY-MM-DDTHH:MM:SS+06:00".
// Date.UTC is a pure static calendar function; no wall clock and no local timezone are involved.

const TS_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\+06:00$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DHAKA_OFFSET_SEC = 6 * 3600;

export interface DhakaTime {
  /** Seconds since the Unix epoch (absolute instant). */
  epochSec: number;
  /** Hour a Dhaka clock showed, 0–23. */
  hour: number;
  /** Dhaka calendar day number (days since 1970-01-01). */
  dayNumber: number;
  /** "YYYY-MM-DDTHH" Dhaka clock hour, the hold-capacity bucket. */
  hourKey: string;
}

function validDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] ?? 0;
  return d <= daysInMonth;
}

export function parseTimestamp(s: unknown): DhakaTime | null {
  if (typeof s !== 'string') return null;
  const m = TS_RE.exec(s);
  if (m === null) return null;
  const [y, mo, d, h, mi, se] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  if (!validDate(y, mo, d) || h > 23 || mi > 59 || se > 59) return null;
  const dhakaWallSec = Date.UTC(y, mo - 1, d, h, mi, se) / 1000;
  return {
    epochSec: dhakaWallSec - DHAKA_OFFSET_SEC,
    hour: h,
    dayNumber: Math.floor(dhakaWallSec / 86400),
    hourKey: s.slice(0, 13),
  };
}

/** "YYYY-MM-DD" → Dhaka calendar day number, or null if malformed. */
export function parseDateDay(s: unknown): number | null {
  if (typeof s !== 'string') return null;
  const m = DATE_RE.exec(s);
  if (m === null) return null;
  const [y, mo, d] = m.slice(1).map(Number) as [number, number, number];
  if (!validDate(y, mo, d)) return null;
  return Date.UTC(y, mo - 1, d) / 86400000;
}

/** Whole minutes from `fromSec` to `toSec`, rounded down. */
export function minutesBetween(fromSec: number, toSec: number): number {
  return Math.floor((toSec - fromSec) / 60);
}
