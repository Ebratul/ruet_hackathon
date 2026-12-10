// Grouping: "both … and …", "either … or …", "all of these: …", "any one of these: …", spoken lists,
// "it is not the case that …" (RL §1.7 "Grouping", "Not and missing"). Backtracking over the places a
// clause can be split, keeping the cheapest parse (fewest unknown/unparseable leaves).
import type { Condition } from './types.js';
import { parseLeaf, type Literals, type Parsed } from './leaf-parser.js';
import { UNKNOWN_PREFIX } from './subject-resolver.js';
import { CompileError } from './compile-error.js';

const SEP = /(\s*,\s*(?:and|or)\s+|\s*;\s*(?:and|or)?\s*|\s*,\s*|\s+and\s+|\s+or\s+)/gi;
const UNPARSEABLE_COST = 10;
const MAX_DEPTH = 8;

const ALL_INTRO = /^(?:all (?:of )?(?:these|the following)(?: (?:conditions|things))?(?: (?:hold|are true|apply|are met|come together))?|(?:two|three|four|five|six|seven|\d+) (?:things|conditions)(?: (?:all )?(?:come together|are true|hold|happen|apply|are met))?|these (?:two|three|four|five|six|\d+) (?:things|conditions)(?: (?:all )?(?:hold|are true|are met|come together))?|every one of these|each of these)\s*:\s*/i;
const ANY_INTRO = /^(?:any (?:one )?of (?:these|the following)(?: (?:conditions|things))?(?: (?:holds|is true|applies|is met))?|at least one of (?:these|the following)(?: (?:conditions|things))?(?: (?:holds|is true|applies|is met))?|one or more of these)\s*:\s*/i;
const NOT_INTRO = /^it is not the case that\s+/i;
const ITEM_GLUE = /^(?:(?:and|also|plus|as well as|then)\s+|on top of (?:both of |all of |each of )?(?:those|that|these|this|them)(?: two| three)?,?\s+|in addition,?\s+|additionally,?\s+)+/i;

/**
 * Deterministic work limit shared by every rule of one ruleset (≈ 1 µs per step): a pathological text is
 * dropped instead of blocking the server past the 8 s limit, and the same text always gets the same result.
 */
export interface CompileBudget { steps: number }
export function newBudget(): CompileBudget {
  return { steps: 4_000_000 };
}

interface Piece { text: string; connector: 'and' | 'or' | 'comma' | 'none' }

function cleanItem(s: string): string {
  return s.trim().replace(/^[,;:\s]+|[,;:.\s]+$/g, '').replace(ITEM_GLUE, '').trim();
}

/** Split into segments and the separators between them. */
function segments(text: string): { segs: string[]; seps: string[] } {
  const parts = text.split(SEP);
  const segs: string[] = [];
  const seps: string[] = [];
  for (let i = 0; i < parts.length; i += 1) (i % 2 === 0 ? segs : seps).push(parts[i]!);
  return { segs, seps };
}

function connectorOf(sep: string): Piece['connector'] {
  if (/\band\b/i.test(sep)) return 'and';
  if (/\bor\b/i.test(sep)) return 'or';
  return 'comma';
}

export class ConditionParser {
  private memo = new Map<string, Parsed | null>();
  private tick(): void {
    this.budget.steps -= 1;
    if (this.budget.steps < 0) throw new CompileError('condition too complex to compile');
  }

  constructor(private readonly lit: Literals, private readonly budget: CompileBudget = newBudget()) {}

  parse(text: string, depth = 0): Parsed | null {
    this.tick();
    const t = cleanItem(text);
    const key = `${depth > MAX_DEPTH ? 'X' : ''}${t}`;
    if (this.memo.has(key)) return this.memo.get(key)!;
    const r = depth > MAX_DEPTH ? null : this.parseUncached(t, depth);
    this.memo.set(key, r);
    return r;
  }

  private parseUncached(t: string, depth: number): Parsed | null {
    if (t === '') return null;
    if (t === '__ALL_EMPTY__') return { cond: { all: [] }, cost: 0 };
    if (t === '__ANY_EMPTY__') return { cond: { any: [] }, cost: 0 };
    let m: RegExpExecArray | null;
    const options: Parsed[] = [];

    if ((m = NOT_INTRO.exec(t))) {
      const inner = this.parse(t.slice(m[0].length), depth + 1);
      if (inner) options.push({ cond: { not: inner.cond }, cost: inner.cost });
    }
    if ((m = ALL_INTRO.exec(t))) {
      const l = this.list(t.slice(m[0].length), 'and', depth, 2);
      if (l) options.push(l);
    }
    if ((m = ANY_INTRO.exec(t))) {
      const l = this.list(t.slice(m[0].length), 'or', depth, 2);
      if (l) options.push(l);
    }
    if (/^both\s+/i.test(t)) {
      const l = this.list(t.replace(/^both\s+/i, ''), 'and', depth, 2, 2);
      if (l) options.push(l);
    }
    if (/^either\s+/i.test(t)) {
      const l = this.list(t.replace(/^either\s+/i, ''), 'or', depth, 2, 2);
      if (l) options.push(l);
    }
    const explicitGroup = NOT_INTRO.test(t) || ALL_INTRO.test(t) || ANY_INTRO.test(t) || /^(?:both|either)\s+/i.test(t);
    if (explicitGroup && options.length === 0) return null; // a group marker is never a leaf: reject this split
    if (options.length === 0) {
      // Lists first: on equal cost a split into several leaves beats one leaf swallowing two facts.
      for (const kind of ['and', 'or'] as const) {
        const l = this.list(t, kind, depth, 2, Infinity, true);
        if (l) options.push(l);
      }
      const leaf = parseLeaf(t, this.lit);
      // A leaf spanning an unsplit "and"/"or" is suspicious: it must beat any real split clearly.
      if (leaf) options.push(/\s(?:and|or)\s/i.test(t) ? { ...leaf, cost: leaf.cost + 2 } : leaf);
    }
    if (options.length === 0) {
      // Unparseable clause: an undefined fact (missing ⇒ false; a surrounding not makes it true).
      return { cond: { fact: `${UNKNOWN_PREFIX}${t.toLowerCase()}`, op: 'eq', value: true }, cost: UNPARSEABLE_COST };
    }
    return options.reduce((a, b) => (b.cost < a.cost ? b : a));
  }

  /** Best partition of `text` into ≥ min items joined by `kind` (commas allowed between items). */
  private list(text: string, kind: 'and' | 'or', depth: number, min: number, max = Infinity, bare = false): Parsed | null {
    const { segs, seps } = segments(text);
    const n = segs.length;
    if (n < min) return null;
    const joined = (i: number, j: number): string => {
      let s = segs[i]!;
      for (let k = i; k < j; k += 1) s += seps[k]! + segs[k + 1]!;
      return s;
    };
    // best[i][c] = cheapest parse of segs i..n-1 into exactly c items (c capped).
    const cap = Math.min(max, n);
    const best = new Map<string, { items: Condition[]; cost: number } | null>();
    const solve = (i: number, c: number): { items: Condition[]; cost: number } | null => {
      const k = `${i}:${c}`;
      if (best.has(k)) return best.get(k)!;
      let out: { items: Condition[]; cost: number } | null = null;
      if (c === 1) {
        const p = this.parse(joined(i, n - 1), depth + 1);
        out = p ? { items: [p.cond], cost: p.cost } : null;
      } else {
        for (let j = i; j < n - 1; j += 1) {
          this.tick();
          const conn = connectorOf(seps[j]!);
          if (conn !== 'comma' && conn !== kind) continue;
          const head = this.parse(joined(i, j), depth + 1);
          if (!head) continue;
          const tail = solve(j + 1, c - 1);
          if (!tail) continue;
          const cost = head.cost + tail.cost;
          if (out === null || cost < out.cost) out = { items: [head.cond, ...tail.items], cost };
        }
      }
      best.set(k, out);
      return out;
    };
    let result: Parsed | null = null;
    for (let c = min; c <= cap; c += 1) {
      const r = solve(0, c);
      // On equal cost prefer more items at this level, so a nested group never swallows its siblings.
      if (r && (result === null || r.cost <= result.cost)) {
        result = { cond: kind === 'and' ? { all: r.items } : { any: r.items }, cost: r.cost };
      }
    }
    // A bare list must actually contain its connector word somewhere between items.
    if (bare && result && !new RegExp(`\\b${kind}\\b`, 'i').test(seps.join(' '))) return null;
    return result;
  }
}
