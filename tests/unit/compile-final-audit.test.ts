// Wordings from the final pre-submission audit (fresh texts written from RL §1.7). Each must compile to the tree shown.
import { describe, expect, it } from 'vitest';
import { compileRule } from '../../src/modules/rules/compile.js';

const CASES: Array<[string, unknown]> = [
  // A condition after "and" must never be swallowed by a bare predicate ("the payee is new").
  ["If the payee is new and the customer's account is 30 days old or less, decline it as mule activity and keep checking the rest.",
    { all: [{ fact: 'counterparty.is_new', op: 'eq', value: true }, { fact: 'event.customer.account_age_days', op: 'lte', value: 30 }] }],
  // A range said once: the second bound repeats the subject.
  ['If the amount is 1000 or more and 5000 or less, hold it as card testing and keep checking the rest.',
    { all: [{ fact: 'event.amount', op: 'gte', value: 1000 }, { fact: 'event.amount', op: 'lte', value: 5000 }] }],
  ["If the transaction happened at an hour, by the clock in Dhaka, of 1 or more and 4 or less, and the event is made away from the customer's usual city or district, hold it for the analysts as an account takeover and keep checking the rest.",
    { all: [{ fact: 'txn.hour', op: 'gte', value: 1 }, { fact: 'txn.hour', op: 'lte', value: 4 }, { fact: 'txn.geo_is_home', op: 'eq', value: false }] }],
  // "device was changed N minutes ago" is the device-change feature.
  ["If the customer's device was changed 30 minutes ago or less and the customer last logged in successfully 10 minutes ago or less, hold it as an account takeover and keep checking the rest.",
    { all: [{ fact: 'f.mins_since_device_change', op: 'lte', value: 30 }, { fact: 'f.mins_since_login', op: 'lte', value: 10 }] }],
];

describe('final audit wordings', () => {
  for (const [text, when] of CASES) {
    it(text.slice(0, 80), () => {
      expect(compileRule({ id: 'T', priority: 1, enabled: true, text }).when).toEqual(when);
    });
  }
});
