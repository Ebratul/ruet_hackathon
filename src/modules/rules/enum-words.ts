// Published enum values said in plain words (RL §1.7 "Published enum values … may be said in plain words").
const PLAIN: Array<[RegExp, string]> = [
  [/^elderly$/i, 'ELDERLY'],
  [/^students?$/i, 'STUDENT'],
  [/^salaried$/i, 'SALARIED'],
  [/^business$/i, 'BUSINESS'],
  [/^expat famil(?:y|ies)$/i, 'EXPAT_FAMILY'],
  [/^general$/i, 'GENERAL'],
  [/^online$/i, 'ONLINE'],
  [/^(?:pos|point of sale|in person)$/i, 'POS'],
  [/^(?:rtgs|npsb|beftn)$/i, ''],
  [/^internal$/i, 'INTERNAL'],
  [/^legit$/i, 'LEGIT'],
  [/^fraud$/i, 'FRAUD'],
  // Event types by their plain names (RL §2 "Event types").
  [/^logins?$/i, 'LOGIN'],
  [/^device changes?$/i, 'DEVICE_CHANGE'],
  [/^sim swaps?$/i, 'SIM_SWAP'],
  [/^password resets?$/i, 'PASSWORD_RESET'],
  [/^beneficiary adds?$/i, 'BENEFICIARY_ADD'],
  [/^transfers?$/i, 'TRANSFER'],
  [/^mfs cash-?outs?$/i, 'MFS_CASHOUT'],
  [/^card payments?$/i, 'CARD_TXN'],
  [/^bill payments?$/i, 'BILL_PAY'],
  [/^salary credits?$/i, 'SALARY_CREDIT'],
  [/^incoming remittances?$/i, 'REMITTANCE_IN'],
  [/^analyst verdicts?$/i, 'ANALYST_VERDICT'],
];

/** Regex source for a plain enum word inside a spoken list. */
export const PLAIN_ENUM_ITEM = String.raw`(?:elderly|students?|salaried|business|expat famil(?:y|ies)|general|online|point of sale|in person|pos|rtgs|npsb|beftn|internal|legit|fraud|logins?|device changes?|SIM swaps?|sim swaps?|password resets?|beneficiary adds?|transfers?|MFS cash-?outs?|mfs cash-?outs?|card payments?|bill payments?|salary credits?|incoming remittances?|analyst verdicts?)`;

/** "online" → "ONLINE"; "18-25" stays as written; undefined when not a published value. */
export function plainEnum(word: string): string | undefined {
  const w = word.trim();
  if (/^\d+-\d+$|^60\+$/.test(w)) return w;
  for (const [re, v] of PLAIN) if (re.test(w)) return v === '' ? w.toUpperCase() : v;
  return undefined;
}
