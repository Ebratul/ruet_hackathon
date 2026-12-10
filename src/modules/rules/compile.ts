// English → compiled ruleset. Phase 2 placeholder: keeps the default and no rules (replaced in Phase 4).
import type { CompiledRuleset } from './types.js';
import type { Decision, Reason } from '../../config/constants.js';

export class CompileError extends Error {}

export function emptyRuleset(raw: Record<string, unknown>): CompiledRuleset {
  const def = (raw.default ?? {}) as { decision?: Decision; reason?: Reason };
  return {
    version: typeof raw.version === 'string' ? raw.version : '',
    default: { decision: def.decision ?? 'APPROVE', reason: def.reason ?? 'NONE' },
    rules: [],
    factKeys: [],
  };
}

export function compileRuleset(raw: Record<string, unknown>): CompiledRuleset {
  return emptyRuleset(raw);
}
