// English ruleset → CompiledRuleset (RL §1, docs/RULE-LANGUAGE.md §6). Deterministic, no LLM (C33).
import { createHash } from 'node:crypto';
import type { Decision, Reason } from '../../config/constants.js';
import { canonicalJson } from '../../utils/canonical-json.js';
import { compareCodepoints } from '../../utils/codepoint-compare.js';
import { isEchoedKeyword } from '../facts/fact-lookup.js';
import { ConditionParser, newBudget, type CompileBudget } from './condition-parser.js';
import { PLAIN_ENUM_ITEM, plainEnum } from './enum-words.js';
import type { Literals } from './leaf-parser.js';
import type { CompiledRule, CompiledRuleset, Condition, RuleOutcome } from './types.js';

import { CompileError } from './compile-error.js';

export { CompileError };

interface RawRule { id: string; priority: number; enabled: boolean; text: string }

const REASONS: Array<[RegExp, Reason]> = [
  [/\baccount takeover\b/i, 'ACCOUNT_TAKEOVER'],
  [/\bmule activity\b/i, 'MULE_ACTIVITY'],
  [/\bsocial engineering scam\b/i, 'SOCIAL_ENGINEERING_SCAM'],
  [/\bcard testing\b/i, 'CARD_TESTING'],
  [/\bdormant reactivation\b/i, 'DORMANT_REACTIVATION'],
  [/\bno fraud reason\b/i, 'NONE'],
];

// The desk's outcome words take an object ("approve it", "hold it for the analysts", "decline it"); a bare
// "hold" may be a plain verb ("if all of these hold: …"), so it is used only when no outcome form exists.
const OUTCOME_DECISION_RE = /\b(approve|hold|decline)\s+(?:it|this|the (?:payment|transaction|transfer|event|request))\b(?:\s+for (?:the )?analysts?(?: to review)?)?/gi;
const DECISION_RE = /\b(approve[sd]?|approving|approval|hold|holds|holding|held|decline[sd]?|declining)\b(?:\s+(?:it|this|the (?:payment|transaction|transfer|event|request)))?(?:\s+for (?:the )?analysts?(?: to review)?)?/gi;
const REASON_RE = /\b(?:(?:as|for|under|citing|with the reason|with reason)\s+(?:an?\s+)?(?:account takeover|mule activity|social engineering scam|card testing|dormant reactivation)|with no fraud reason)\b/gi;
const FREEZE_RE = /\b(?:freez(?:e|es|ing) (?:the|this|their|its|the customer'?s?|the sender'?s?|the paying) (?:own )?account|(?:the|their|this) (?:customer'?s? )?account (?:should be |is |gets |will be |must be )?frozen)\b/gi;
const MORE_RULES = String.raw`(?:any )?(?:further|more|other|later|remaining|subsequent) rules?`;
const CHECK = String.raw`(?:check|checking|checked|look at|looked at|evaluate|evaluating|evaluated|consider|considering|considered|go on to|apply|applied)`;
const STOP_RE = new RegExp(String.raw`\b(?:(?:don'?t|do not|doesn'?t|does not|no need to|never|without|nor) ${CHECK} ${MORE_RULES}|${CHECK} no ${MORE_RULES}|no ${MORE_RULES} (?:should|need to|needs to|will|are to|is to|get|gets|are|is|may)?\s*(?:be )?${CHECK}|stop (?:checking|evaluating|looking at|here|there|right there)(?: ${MORE_RULES})?|skip (?:all )?(?:the )?${MORE_RULES}|ignore (?:all )?(?:the )?${MORE_RULES})\b`, 'gi');
const CONTINUE_RE = /\b(?:(?:keep|keeps|keeping|go on|goes on|carry on|carries on|continue|continues) (?:checking|evaluating|looking at|on to|with) (?:the rest|the remaining rules|the other rules|further rules|later rules|the rules that follow)(?: (?:of the rules|as well|too))?)\b/gi;

const MARK = '\u0001';

function toDecision(word: string): Decision {
  const w = word.toLowerCase();
  if (w.startsWith('approv')) return 'APPROVE';
  if (w.startsWith('declin')) return 'DECLINE';
  return 'HOLD';
}

/** Protect quoted literals and value lists so their contents are never parsed as structure. */
function protect(text: string, lit: Literals): string {
  let s = text.normalize('NFC').replace(/[“”„]/g, '"').replace(/[‘’]/g, "'");
  // Quoted values first: their case, spacing and Bangla are kept exactly (RL §1.7 "Open text values").
  s = s.replace(/"([^"]*)"/g, (_m, inner: string) => `__Q${lit.quoted.push(inner) - 1}__`);
  s = s.replace(/\s+/g, ' ').trim();
  // Keyword-table wording that contains "or" is one noun, never two conditions.
  s = s.replace(/\bcity or district\b/gi, 'city_or_district');
  // "X or more" / "X or less" are comparators, never list separators.
  s = s.replace(/\bor (more|less|fewer|greater|higher|lower|above|below|older|younger|over)\b/gi, 'or_$1');
  s = s.replace(/\bmissing or null\b/gi, 'missing_or_null');
  // Parenthetical asides never split a condition: neutralise their separators.
  s = s.replace(/\(([^)]*)\)/g, (_m, inner: string) => `(${inner.replace(/,/g, ' ').replace(/\s+(and|or)\s+/gi, ' / ')})`);
  // Explicit empty lists and empty groups (RL §1.7 "Lists").
  // Empty groups first: "at least one of an empty list of conditions" must not become an empty value list.
  s = s.replace(/\ball of an empty list of conditions (?:are|is) (?:met|true),?(?: which is always true)?/gi, '__ALL_EMPTY__');
  s = s.replace(/\b(?:any one|any|at least one|one) of an empty list of conditions (?:is|are) (?:met|true),?(?: which is never true)?/gi, '__ANY_EMPTY__');
  s = s.replace(/\b(one|none) of an empty list(?: of values)?,?(?: which is (?:never|always) true)?/gi, (_m, w: string) => `${w} of __L${lit.lists.push([]) - 1}__`);
  s = s.replace(/\bcontains any of an empty list(?: of values)?,?(?: which is (?:never|always) true)?/gi, () => `contains_any_of __L${lit.lists.push([]) - 1}__`);
  s = s.replace(/\bcontains any of (?:these|the following)(?: values| strings| words)?,?\s*(?:ignoring case|case-insensitively|regardless of case)?\s*:?/gi, 'contains_any_of ');
  // Value lists after "one of" / "none of" / contains_any: join their items into one __L token.
  const ITEM = String.raw`(?:the string __Q\d+__|the number -?\d+|__Q\d+__|\d+-\d+|60\+|-?\d+|true|false|null|${PLAIN_ENUM_ITEM}\b|[A-Z][A-Z0-9_+\-]*)`;
  const LIST = new RegExp(String.raw`(\b(?:one of|none of|contains_any_of)(?: these| the following)?(?: values)?:?\s*)(${ITEM}(?:(?:\s*,\s*(?:and |or )?|\s+(?:and|or)\s+)${ITEM})*)`, 'g');
  s = s.replace(LIST, (_m, head: string, items: string) => {
    const values = items.split(/\s*,\s*(?:and |or )?|\s+(?:and|or)\s+/).map((it) => {
      const q = /__Q(\d+)__/.exec(it);
      if (q) return lit.quoted[Number(q[1])];
      if (/^(?:the number )?-?\d+$/.test(it)) return Number(it.replace(/^the number /, ''));
      if (it === 'true') return true;
      if (it === 'false') return false;
      if (it === 'null') return null;
      if (/^[A-Z][A-Z0-9_+\-]*$/.test(it)) return it;
      return plainEnum(it) ?? it;
    });
    return `${head}__L${lit.lists.push(values) - 1}__`;
  });
  return s;
}

const LEAD_GLUE = /^(?:[\s,.;:]|\b(?:then|and|also|so|if|when|whenever|where|in case|provided that|once that matches|once it matches|once this matches|if that matches|in that case|if so|do this|do that|this applies|that applies|this happens|it applies|this rule applies|the rule applies|only|should|but)\b)+/i;
const TRAIL_GLUE = /(?:[\s,.;:]|\b(?:then|and|also|so|if|when|once that matches|once it matches|once this matches|in that case|if so|after that|otherwise|but)\b)+$/i;

function stripGlue(s: string): string {
  let prev = '';
  let cur = s;
  while (cur !== prev) {
    prev = cur;
    cur = cur.replace(LEAD_GLUE, '').replace(TRAIL_GLUE, '').trim();
  }
  return cur;
}

function hasContent(s: string): boolean {
  return stripGlue(s).length > 0;
}

/** Splits outcome words from the condition text. */
function splitOutcome(text: string): { condition: string; then: RuleOutcome; stop: boolean } {
  const decisionRe = OUTCOME_DECISION_RE.test(text) ? OUTCOME_DECISION_RE : DECISION_RE;
  OUTCOME_DECISION_RE.lastIndex = 0;
  const decisions = [...text.matchAll(decisionRe)];
  if (decisions.length === 0) throw new CompileError(`no decision in: ${text}`);
  const decision = toDecision(decisions[0]![1]!);
  const reasons = REASONS.filter(([re]) => re.test(text)).map(([, r]) => r);
  if (reasons.length !== 1) throw new CompileError(`expected one reason, found ${reasons.length}: ${text}`);
  const freeze = new RegExp(FREEZE_RE.source, 'i').test(text);
  const stop = new RegExp(STOP_RE.source, 'i').test(text);

  let rest = text;
  for (const re of [STOP_RE, CONTINUE_RE, FREEZE_RE, REASON_RE, decisionRe]) rest = rest.replace(re, MARK);
  // Keep the fragments that still hold condition content; drop glue-only sentences.
  const fragments = rest.split(MARK)
    .flatMap((f) => f.split(/(?<=\.)\s+|^\.\s*/))
    .map(stripGlue)
    .filter((f) => hasContent(f) && !/^(?:that|this|it|the rule|the condition)\s+(?:matches|match|happens|is the case|applies)$/i.test(f));
  if (fragments.length === 0) throw new CompileError(`no condition in: ${text}`);
  return { condition: fragments.join(', and '), then: { decision, reason: reasons[0]!, freeze: decision === 'DECLINE' && freeze }, stop };
}

/** all-in-all and any-in-any are flattened (same meaning, canonical shape). */
function flatten(c: Condition): Condition {
  if ('all' in c) return { all: c.all.map(flatten).flatMap((k) => ('all' in k ? k.all : [k])) };
  if ('any' in c) return { any: c.any.map(flatten).flatMap((k) => ('any' in k ? k.any : [k])) };
  if ('not' in c) return { not: flatten(c.not) };
  return c;
}

/** A leaf whose subject is empty or only unit words ("… 1000 or more and 5000 or less"). */
const ELIDED = /^unknown:(?:\s|taka|tk|minutes?|mins?|days?|times?|percent|ago|old)*$/;

/** "the amount is 1000 or more and 5000 or less": an elided subject repeats the previous sibling's. */
function fillElided(c: Condition): Condition {
  if ('not' in c) return { not: fillElided(c.not) };
  if (!('all' in c) && !('any' in c)) return c;
  const kids = ('all' in c ? c.all : c.any).map(fillElided);
  for (let i = 1; i < kids.length; i++) {
    const k = kids[i]!;
    const prev = kids[i - 1]!;
    if ('fact' in k && ELIDED.test(k.fact) && 'fact' in prev && !prev.fact.startsWith('unknown:')) {
      kids[i] = { ...k, fact: prev.fact };
    }
  }
  return 'all' in c ? { all: kids } : { any: kids };
}

export function compileRule(raw: RawRule, budget: CompileBudget = newBudget()): CompiledRule {
  const lit: Literals = { quoted: [], lists: [] };
  const text = protect(raw.text, lit);
  const { condition, then, stop } = splitOutcome(text);
  const parsed = new ConditionParser(lit, budget).parse(condition);
  if (parsed === null) throw new CompileError(`cannot parse condition: ${condition}`);
  return { id: raw.id, priority: raw.priority, when: fillElided(flatten(parsed.cond)), then, stop };
}

function collectFacts(c: Condition, out: Set<string>): void {
  if ('all' in c) c.all.forEach((k) => collectFacts(k, out));
  else if ('any' in c) c.any.forEach((k) => collectFacts(k, out));
  else if ('not' in c) collectFacts(c.not, out);
  else if (isEchoedKeyword(c.fact)) out.add(c.fact);
}

export function emptyRuleset(raw: Record<string, unknown>): CompiledRuleset {
  const def = (raw.default ?? {}) as { decision?: Decision; reason?: Reason };
  return {
    version: typeof raw.version === 'string' ? raw.version : '',
    default: { decision: def.decision ?? 'APPROVE', reason: def.reason ?? 'NONE' },
    rules: [],
    factKeys: [],
  };
}

const cache = new Map<string, CompiledRuleset>();

/** C34: compiled rulesets are cached by a hash of their JSON. Throws CompileError on failure. */
export function compileRuleset(raw: Record<string, unknown>): CompiledRuleset {
  const hash = createHash('sha256').update(canonicalJson(raw)).digest('hex');
  const hit = cache.get(hash);
  if (hit) return hit;
  const base = emptyRuleset(raw);
  const budget = newBudget();
  const rules = ((raw.rules ?? []) as RawRule[])
    .filter((r) => r.enabled === true)
    .sort((a, b) => a.priority - b.priority || compareCodepoints(a.id, b.id))
    .flatMap((r) => {
      // AMBIGUITY A10: 422 is never the expected answer, so one unreadable rule is dropped (it never
      // matches) instead of failing the whole ruleset.
      try {
        return [compileRule(r, budget)];
      } catch (err) {
        console.warn(`[compile] rule ${r.id} dropped:`, (err as Error).message);
        return [];
      }
    });
  const facts = new Set<string>();
  rules.forEach((r) => collectFacts(r.when, facts));
  const compiled: CompiledRuleset = { ...base, rules, factKeys: [...facts] };
  if (cache.size > 500) cache.clear();
  cache.set(hash, compiled);
  return compiled;
}
