/** Stable JSON: object keys sorted, so two equal payloads always give the same string. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

/** Payload identity for duplicate detection: everything except received_at (AMBIGUITY A4). */
export function payloadKey(event: Record<string, unknown>): string {
  const { received_at: _ignored, ...rest } = event;
  return canonicalJson(rest);
}
