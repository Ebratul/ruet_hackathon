// One generic evaluator for every row of FEATURES (RL §1.6). Pure and synchronous.
import { getPath } from '../../utils/path.js';
import type { HistoryEvent } from '../session/session.js';
import type { FeatureDef } from './feature-table.js';

function distinctKey(v: unknown): string {
  return `${typeof v}:${JSON.stringify(v)}`;
}

/** Value of `def` for `current` given the night's earlier `history`; undefined = missing. */
export function computeFeature(def: FeatureDef, history: readonly HistoryEvent[], current: HistoryEvent): unknown {
  const keyValue = getPath(current.event, def.key);
  if (keyValue === undefined) return undefined; // RL §1.6 item 3
  const from = def.window === null ? -Infinity : current.t - def.window * 60;

  const qualifies = (h: HistoryEvent): boolean =>
    def.types.includes(h.type)
    && getPath(h.event, def.key) === keyValue
    && h.t >= from && h.t <= current.t
    && (def.filter === undefined || def.filter(h.event));

  const rows = history.filter(qualifies);
  if (def.includeCurrent && qualifies(current)) rows.push(current);

  switch (def.agg) {
    case 'count':
      return rows.length;
    case 'distinct': {
      const seen = new Set<string>();
      for (const r of rows) {
        const v = getPath(r.event, def.field!);
        if (v !== undefined) seen.add(distinctKey(v));
      }
      return seen.size;
    }
    case 'sum': {
      let total = 0;
      for (const r of rows) {
        const a = getPath(r.event, 'amount');
        if (typeof a === 'number') total += a;
      }
      return total;
    }
    case 'max': {
      let best: number | undefined;
      for (const r of rows) {
        const a = getPath(r.event, 'amount');
        if (typeof a === 'number' && (best === undefined || a > best)) best = a;
      }
      return best;
    }
    case 'latest': {
      const last = rows[rows.length - 1];
      return last === undefined ? undefined : getPath(last.event, def.field!);
    }
    case 'minsSince': {
      const last = rows[rows.length - 1];
      return last === undefined ? undefined : Math.floor((current.t - last.t) / 60);
    }
    default:
      return undefined;
  }
}
