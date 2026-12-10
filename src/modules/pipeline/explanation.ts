/** Human-readable explanation of a rule-engine decision (required, not scored). */
export function explain(
  decision: string,
  reasons: string[],
  matched: string[],
  facts: Record<string, unknown>,
  froze: boolean,
): string {
  const factText = Object.entries(facts).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ');
  const by = matched.length > 0 ? `by ${matched.join(', ')}` : 'by the ruleset default (no rule matched)';
  const freeze = froze ? '; account frozen' : '';
  return `${decision} ${by} (${reasons.join(', ')})${freeze}${factText ? `; facts: ${factText}` : ''}.`;
}
