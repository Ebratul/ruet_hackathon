// Suite B: seeded generator of valid random nights (PS §7 event shapes). Same seed ⇒ same night.
// Events carry no session_id; the sender adds one, so one night can be replayed under many sessions.

export type Ev = Record<string, unknown> & { seq: number; type: string };

export interface GenNight {
  seed: number;
  start: Ev;
  /** seq 2..N in seq order (SESSION_END last). */
  events: Ev[];
  /** seqs that are never delivered (never 1). */
  dropped: Set<number>;
  accountIds: string[];
  openingBalances: Map<string, number>;
}

/** mulberry32: small, fast, deterministic PRNG. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Pick {
  constructor(readonly r: () => number) {}
  int(lo: number, hi: number): number { return lo + Math.floor(this.r() * (hi - lo + 1)); }
  one<T>(xs: readonly T[]): T { return xs[Math.floor(this.r() * xs.length)]!; }
  chance(p: number): boolean { return this.r() < p; }
  weighted<T>(xs: ReadonlyArray<[T, number]>): T {
    const total = xs.reduce((s, [, w]) => s + w, 0);
    let x = this.r() * total;
    for (const [v, w] of xs) { x -= w; if (x < 0) return v; }
    return xs[xs.length - 1]![0];
  }
  shuffle<T>(xs: T[]): T[] {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(this.r() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
    return a;
  }
}

/** Dhaka timestamp `secs` after 2026-12-10T21:00:00+06:00 (nights stay within one calendar day). */
export function tsAt(secs: number): string {
  const h = 21 + Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return `2026-12-10T${p(h)}:${p(m)}:${p(s)}+06:00`;
}

const OUTCOMES = [
  'hold it for the analysts as an account takeover',
  'hold it for the analysts as mule activity',
  'hold it for the analysts as card testing',
  'hold it for the analysts as mule activity',
  'hold it for the analysts as a social engineering scam',
  'decline it as card testing',
  'decline it as a dormant reactivation',
  'decline it as mule activity and freeze the account',
  'decline it as an account takeover and freeze the account',
  'approve it with no fraud reason',
];

function condition(p: Pick): string {
  return p.one([
    () => `the amount is ${p.one([500, 2000, 10000, 15000, 50000])} Taka or more`,
    () => `the amount is ${p.one([50, 100, 500])} Taka or more`,
    () => 'the transfer is sent over the internal rail',
    () => `the amount is less than ${p.one([100, 1000, 5000])} Taka`,
    () => "it's a transfer to a payee they have never paid before",
    () => "the customer's SIM was swapped 60 minutes ago or less",
    () => 'the customer has failed to log in 2 or more times in the 45 minutes before this event',
    () => 'the account has already sent 1 or more outgoing payments (transfers, MFS cash-outs, card payments or bill payments) in the 10 minutes before this one',
    () => 'the memo contains any of these, ignoring case: "gift", "উপহার", "Prize"',
    () => `the customer's segment is one of these: STUDENT, ELDERLY`,
    () => 'the transfer is sent by RTGS',
    () => `the number of different MFS agents the customer cashed out with in the 90 minutes before this one, counting this one, is ${p.int(2, 3)} or more`,
  ])();
}

function ruleText(p: Pick): string {
  const conds = Array.from({ length: p.int(1, 2) }, () => condition(p));
  const stop = p.chance(0.4) ? "don't check any further rules" : 'keep checking the rest';
  return `If ${conds.join(', and ')}, ${p.one(OUTCOMES)}, and ${stop}.`;
}

export function ruleset(p: Pick, version: string): Record<string, unknown> {
  const n = p.int(0, 5);
  return {
    version,
    default: p.chance(0.85) ? { decision: 'APPROVE', reason: 'NONE' } : { decision: 'HOLD', reason: 'MULE_ACTIVITY' },
    rules: Array.from({ length: n }, (_, i) => ({
      id: `R-${String(i + 1).padStart(2, '0')}`,
      priority: p.int(1, 4) * 10,
      enabled: p.chance(0.85),
      text: ruleText(p),
    })),
  };
}

const CITIES = ['Dhaka', 'Rajshahi', 'Khulna', 'Sylhet'];
const SEGMENTS = ['STUDENT', 'SALARIED', 'BUSINESS', 'ELDERLY', 'EXPAT_FAMILY', 'GENERAL'];
const AGE_BANDS = ['18-25', '26-35', '36-45', '46-59', '60+'];
const AMOUNTS = [50, 100, 500, 2000, 9000, 10000, 15000, 50000, 120000];

export function generateNight(seed: number, opts: { drops: boolean; balanceScale?: number }): GenNight {
  const p = new Pick(rng(seed));
  const nAcc = p.int(2, 4);
  const accountIds = Array.from({ length: nAcc }, (_, i) => `A-${i + 1}`);
  const scale = opts.balanceScale ?? 1;
  const openingBalances = new Map(accountIds.map((a) => [a, p.one([0, 5000, 80000, 250000, 1000000]) * scale]));
  const customers = new Map(accountIds.map((a, i) => [a, {
    id: `C-${i + 1}`, segment: p.one(SEGMENTS), age_band: p.one(AGE_BANDS), account_age_days: p.int(0, 3000),
    last_active_days: p.int(0, 200), avg_monthly_out: p.one([0, 5000, 30000]), home_geo: p.one(CITIES),
  }]));

  let secs = 0;
  const tick = () => { secs += p.int(1, 420); return tsAt(Math.min(secs, 10 * 3600)); };
  const startTs = tsAt(0);
  const start: Ev = {
    seq: 1, type: 'SESSION_START', ts: startTs, received_at: startTs,
    config: {
      night_start: startTs, night_end: '2026-12-11T05:00:00+06:00',
      hold_capacity_per_hour: p.int(1, 6), gap_timeout_ms: opts.drops ? 250 : 1500,
      accounts: accountIds.map((a, i) => ({ account_id: a, customer_id: `C-${i + 1}`, balance: openingBalances.get(a)! })),
      rules: ruleset(p, 'V1'),
    },
  };

  const n = p.int(8, 32);
  const events: Ev[] = [];
  const moneyOutSeqs: number[] = [];
  for (let seq = 2; seq <= n; seq += 1) {
    const ts = tick();
    const received_at = ts; // never earlier than ts (PS §7.2)
    const acct = p.one(accountIds);
    const customer = customers.get(acct)!;
    const base = { seq, ts, received_at };
    const money = () => ({ customer, account_id: acct, amount: p.chance(0.8) ? p.one(AMOUNTS) : p.int(1, 200000) });
    const type = seq === n ? 'SESSION_END' : p.weighted<string>([
      ['TRANSFER', 30], ['MFS_CASHOUT', 8], ['CARD_TXN', 10], ['BILL_PAY', 6], ['SALARY_CREDIT', 5], ['REMITTANCE_IN', 3],
      ['LOGIN', 10], ['SIM_SWAP', 4], ['PASSWORD_RESET', 3], ['DEVICE_CHANGE', 3], ['BENEFICIARY_ADD', 4],
      ['ANALYST_VERDICT', moneyOutSeqs.length > 0 ? 14 : 0], ['RULES_UPDATE', 2],
    ]);
    let ev: Ev;
    switch (type) {
      case 'TRANSFER': {
        const others = accountIds.filter((a) => a !== acct);
        const internal = others.length > 0 && p.chance(0.45);
        ev = { ...base, type, ...money(), rail: internal ? 'INTERNAL' : p.one(['NPSB', 'BEFTN', 'RTGS']),
          device_id: p.one(['D-1', 'D-2', 'D-3']), geo: p.one(CITIES),
          counterparty: { account_id: internal ? p.one(others) : p.one(['X-1', 'X-2', 'X-3', 'X-4']), bank: 'B', name: p.one(['Rahim', 'করিম', 'Ayesha']), first_seen: p.chance(0.5) ? null : '2026-10-15' },
          ...(p.chance(0.3) ? { memo: p.one(['Gift for you', 'উপহার', 'rent', null]) } : {}) };
        moneyOutSeqs.push(seq);
        break;
      }
      case 'MFS_CASHOUT':
        ev = { ...base, type, ...money(), agent_id: p.one(['AG-1', 'AG-2', 'AG-3']), geo: p.one(CITIES) };
        moneyOutSeqs.push(seq);
        break;
      case 'CARD_TXN':
        ev = { ...base, type, ...money(), card_id: p.one(['K-1', 'K-2']), merchant: { id: 'M-1', category: 'GROCERY', country: 'BD' }, entry_mode: p.one(['ONLINE', 'POS']) };
        moneyOutSeqs.push(seq);
        break;
      case 'BILL_PAY':
        ev = { ...base, type, ...money(), biller_category: p.one(['ELECTRICITY', 'WATER']) };
        moneyOutSeqs.push(seq);
        break;
      case 'SALARY_CREDIT': ev = { ...base, type, ...money(), source: 'ACME' }; break;
      case 'REMITTANCE_IN': ev = { ...base, type, ...money(), source_country: 'AE' }; break;
      case 'LOGIN': ev = { ...base, type, customer, device_id: p.one(['D-1', 'D-2']), geo: p.one(CITIES), success: p.chance(0.6) }; break;
      case 'SIM_SWAP': ev = { ...base, type, customer }; break;
      case 'PASSWORD_RESET': ev = { ...base, type, customer, device_id: 'D-2', method: p.one(['SMS', 'EMAIL']) }; break;
      case 'DEVICE_CHANGE': ev = { ...base, type, customer, old_device_id: 'D-1', new_device_id: p.one(['D-2', 'D-3']) }; break;
      case 'BENEFICIARY_ADD': ev = { ...base, type, customer, beneficiary: { account_id: p.one(['X-1', 'X-2']), bank: 'B', name: 'Rahim' } }; break;
      // Mostly about one of the last few money-out events (analysts work recent holds).
      case 'ANALYST_VERDICT': ev = { ...base, type, ref_seq: p.one(moneyOutSeqs.slice(-3)), verdict: p.one(['FRAUD', 'LEGIT']) }; break;
      case 'RULES_UPDATE': ev = { ...base, type, rules: ruleset(p, `V${seq}`) }; break;
      default: ev = { ...base, type: 'SESSION_END' };
    }
    events.push(ev);
  }

  const dropped = new Set<number>();
  if (opts.drops) {
    const k = p.int(1, 2);
    for (let i = 0; i < k; i += 1) dropped.add(p.int(2, n));
  }
  return { seed, start, events, dropped, accountIds, openingBalances };
}
