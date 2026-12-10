---
name: api-spec-analysis
description: Analyse a part of the Night Watch spec before coding it — extract exact requirements, edge cases and ambiguities from the PDFs/docs and derive expected responses. Use at the start of every phase or when a test disagrees with the docs.
---
# API spec analysis

1. **Scope**: name the module/behaviour (e.g. "gap timeout", "f.agents_90m", "verdict on INTERNAL hold").
2. **Read** the matching section: `docs/api-contract.md`, `docs/KEYWORDS.md`, `docs/RULE-LANGUAGE.md`; if anything looks off, check the PDF itself (`PS §n` / `RL §n`).
3. **Extract** into a checklist: inputs, exact outputs (status, body fields), state changes, timing, every "only / except / missing / includes" clause.
4. **Edge cases**: boundaries (exactly W minutes, balance == amount, capacity == limit), missing/null/`""`, type mismatch, duplicates, out of order, frozen, after a RULES_UPDATE.
5. **Ambiguities**: list readings, pick one with a reason, add a row to `api-contract.md §9`, and tell the user in one line.
6. **Expected examples**: write 2–3 concrete event → expected response pairs; they become the first failing tests (see `api-development`).
Do not write `src/` code in this skill.
