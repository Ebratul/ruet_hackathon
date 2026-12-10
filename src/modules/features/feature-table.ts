// One declarative row per feature keyword — must match docs/KEYWORDS.md §3 row for row (49 rows).
import { MONEY_OUT_TYPES } from '../../config/constants.js';
import { getPath } from '../../utils/path.js';

export type Aggregate = 'count' | 'distinct' | 'sum' | 'max' | 'latest' | 'minsSince';
type Filter = (event: Record<string, unknown>) => boolean;

export interface FeatureDef {
  agg: Aggregate;
  /** Event types counted. */
  types: readonly string[];
  /** Path shared with the current event (account_id, customer.id, card_id, device_id, counterparty.account_id). */
  key: string;
  /** Window in minutes ([t−W, t], both ends included); null = whole history (latest / minsSince). */
  window: number | null;
  /** Does the current event also count if it qualifies? */
  includeCurrent: boolean;
  /** Field for distinct / latest; sum and max always use amount. */
  field?: string;
  filter?: Filter;
}

const OUT4 = [...MONEY_OUT_TYPES];
const failed: Filter = (e) => getPath(e, 'success') === false;
const succeeded: Filter = (e) => getPath(e, 'success') === true;
const amountAtLeast = (n: number): Filter => (e) => { const a = getPath(e, 'amount'); return typeof a === 'number' && a >= n; };
const amountAtMost = (n: number): Filter => (e) => { const a = getPath(e, 'amount'); return typeof a === 'number' && a <= n; };
const payeeNew: Filter = (e) => getPath(e, 'counterparty.first_seen') === undefined;

const count = (types: readonly string[], key: string, window: number, filter?: Filter): FeatureDef =>
  ({ agg: 'count', types, key, window, includeCurrent: false, ...(filter ? { filter } : {}) });

export const FEATURES: Record<string, FeatureDef> = {
  'f.agents_90m': { agg: 'distinct', field: 'agent_id', types: ['MFS_CASHOUT'], key: 'account_id', window: 90, includeCurrent: true },
  'f.bills_20m': count(['BILL_PAY'], 'account_id', 20),
  'f.card_30m': count(['CARD_TXN'], 'card_id', 30),
  'f.card_cnt_5m': count(['CARD_TXN'], 'card_id', 5),
  'f.card_count_10m': count(['CARD_TXN'], 'card_id', 10),
  'f.card_max_120m': { agg: 'max', types: ['CARD_TXN'], key: 'card_id', window: 120, includeCurrent: true },
  'f.card_max_30m': { agg: 'max', types: ['CARD_TXN'], key: 'card_id', window: 30, includeCurrent: false },
  'f.card_txn_15m': count(['CARD_TXN'], 'card_id', 15),
  'f.cash_count_60m': count(['MFS_CASHOUT'], 'customer.id', 60),
  'f.cash_max_45m': { agg: 'max', types: ['MFS_CASHOUT'], key: 'account_id', window: 45, includeCurrent: false },
  'f.cashouts_10m': count(['MFS_CASHOUT'], 'account_id', 10),
  'f.cp_senders_30m': { agg: 'distinct', field: 'account_id', types: ['TRANSFER'], key: 'counterparty.account_id', window: 30, includeCurrent: true },
  'f.cust_amt_60m': { agg: 'sum', types: ['TRANSFER', 'LOGIN'], key: 'customer.id', window: 60, includeCurrent: false },
  'f.dev_big_60m': count(['TRANSFER', 'MFS_CASHOUT'], 'device_id', 60, amountAtLeast(10000)),
  'f.dev_fail_30m': count(['LOGIN'], 'device_id', 30, failed),
  'f.dev_people_60m': { agg: 'distinct', field: 'customer.id', types: ['LOGIN', 'TRANSFER'], key: 'device_id', window: 60, includeCurrent: false },
  'f.devices_60m': { agg: 'distinct', field: 'device_id', types: ['LOGIN'], key: 'customer.id', window: 60, includeCurrent: false },
  'f.failed_25m': count(['LOGIN'], 'customer.id', 25, failed),
  'f.failed_logins_20m': count(['LOGIN'], 'customer.id', 20, failed),
  'f.failed_logins_30m': count(['LOGIN'], 'customer.id', 30, failed),
  'f.failed_logins_45m': count(['LOGIN'], 'customer.id', 45, failed),
  'f.failed_logins_60m': count(['LOGIN'], 'customer.id', 60, failed),
  'f.last_memo': { agg: 'latest', field: 'memo', types: ['TRANSFER'], key: 'account_id', window: null, includeCurrent: false },
  'f.last_out_memo': { agg: 'latest', field: 'memo', types: ['TRANSFER', 'MFS_CASHOUT'], key: 'account_id', window: null, includeCurrent: false },
  'f.last_reset_method': { agg: 'latest', field: 'method', types: ['PASSWORD_RESET'], key: 'customer.id', window: null, includeCurrent: false },
  'f.mins_since_device_change': { agg: 'minsSince', types: ['DEVICE_CHANGE'], key: 'customer.id', window: null, includeCurrent: false },
  'f.mins_since_fail': { agg: 'minsSince', types: ['LOGIN'], key: 'customer.id', window: null, includeCurrent: false, filter: failed },
  'f.mins_since_login': { agg: 'minsSince', types: ['LOGIN'], key: 'customer.id', window: null, includeCurrent: false, filter: succeeded },
  'f.mins_since_out': { agg: 'minsSince', types: OUT4, key: 'account_id', window: null, includeCurrent: false },
  'f.mins_since_reset': { agg: 'minsSince', types: ['PASSWORD_RESET'], key: 'customer.id', window: null, includeCurrent: false },
  'f.mins_since_sim_swap': { agg: 'minsSince', types: ['SIM_SWAP'], key: 'customer.id', window: null, includeCurrent: false },
  'f.new_device': { agg: 'latest', field: 'new_device_id', types: ['DEVICE_CHANGE'], key: 'customer.id', window: null, includeCurrent: false },
  'f.out_cnt_60m': count(OUT4, 'account_id', 60),
  'f.out_count_10m': count(OUT4, 'account_id', 10),
  'f.out_count_15m': count(OUT4, 'account_id', 15),
  'f.out_count_20m': count(OUT4, 'account_id', 20),
  'f.out_count_25m': count(OUT4, 'account_id', 25),
  'f.out_count_30m': count(OUT4, 'account_id', 30),
  'f.out_new_sum_90m': { agg: 'sum', types: ['TRANSFER'], key: 'account_id', window: 90, includeCurrent: false, filter: payeeNew },
  'f.out_sum_15m': { agg: 'sum', types: OUT4, key: 'account_id', window: 15, includeCurrent: false },
  'f.out_sum_30m': { agg: 'sum', types: OUT4, key: 'account_id', window: 30, includeCurrent: false },
  'f.out_sum_30m_inc': { agg: 'sum', types: OUT4, key: 'account_id', window: 30, includeCurrent: true },
  'f.out_sum_60m': { agg: 'sum', types: OUT4, key: 'account_id', window: 60, includeCurrent: false },
  'f.out_sum_90m': { agg: 'sum', types: OUT4, key: 'account_id', window: 90, includeCurrent: false },
  'f.payers_60m': { agg: 'distinct', field: 'account_id', types: ['TRANSFER'], key: 'counterparty.account_id', window: 60, includeCurrent: false },
  'f.senders_15m': { agg: 'distinct', field: 'account_id', types: ['TRANSFER'], key: 'counterparty.account_id', window: 15, includeCurrent: true },
  'f.senders_to_cp_60m': { agg: 'distinct', field: 'account_id', types: ['TRANSFER'], key: 'counterparty.account_id', window: 60, includeCurrent: true },
  'f.small_card_10m': count(['CARD_TXN'], 'card_id', 10, amountAtMost(100)),
  'f.tr_max_60m': { agg: 'max', types: ['TRANSFER'], key: 'account_id', window: 60, includeCurrent: false },
};
