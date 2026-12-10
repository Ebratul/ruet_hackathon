---
paths:
  - "src/**/*.ts"
  - "tests/**/*.ts"
---
# TypeScript rules

Constraints referenced: C4, C6–C9.

- `tsconfig` strict + `noUncheckedIndexedAccess`. No `any` in `src/` — use `unknown` and narrow.
- Comparisons: `===`/`!==` only. Fact values are `JsonValue | undefined`; check `typeof` before any comparison;
  `typeof true !== typeof 1`, so `eq true` vs `1` is false by construction.
- Model "missing" as `undefined` (absent or `null` in the event both map to it); keep `""` as a present string.
- Time: only `utils/time.ts` touches timestamps (regex parse → epoch seconds via `Date.UTC(...) / 1000 - 6*3600`
  is allowed **inside that file only**). No `new Date()`, `Date.now()` for graded values. Timers (`setTimeout`) are fine for the gap wait.
- Integers: `Number.isSafeInteger` for validation of `amount`, `seq`, `ref_seq`; arithmetic with plain `number`; `Math.floor` for "rounded down".
- Codepoint ordering for rule-id ties: compare with `[...a]` codepoints, not `localeCompare`.
- Names: `camelCase` functions, `PascalCase` types, keyword strings exactly as in `docs/KEYWORDS.md`.
- Exports: named exports only; one public function per module where possible.
