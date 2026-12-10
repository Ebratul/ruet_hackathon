// Paraphrases in the desk's conventions (RL §1.7) → expected trees. Reviewed by hand.
import { describe, expect, it } from 'vitest';
import { compileRule } from '../../src/modules/rules/compile.js';

const CASES = [
  {
    "text": "If 3 or more different accounts have sent transfers to the same payee account in the 15 minutes before this one, counting this one, decline it as mule activity, freeze the account, and don't check any further rules.",
    "when": {
      "fact": "f.senders_15m",
      "op": "gte",
      "value": 3
    },
    "then": {
      "decision": "DECLINE",
      "reason": "MULE_ACTIVITY",
      "freeze": true
    },
    "stop": true
  },
  {
    "text": "Hold it for the analysts as card testing when the number of card payments of 100 Taka or less made with the same card in the 10 minutes before this one is at least 3, and keep checking the rest.",
    "when": {
      "fact": "f.small_card_10m",
      "op": "gte",
      "value": 3
    },
    "then": {
      "decision": "HOLD",
      "reason": "CARD_TESTING",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "Decline it as a dormant reactivation when both the customer was last active 180 days ago or more and the amount is more than 300 percent of the customer's average monthly outgoing amount. Don't check any further rules.",
    "when": {
      "all": [
        {
          "fact": "event.customer.last_active_days",
          "op": "gte",
          "value": 180
        },
        {
          "fact": "txn.amount_pct_of_monthly_avg",
          "op": "gt",
          "value": 300
        }
      ]
    },
    "then": {
      "decision": "DECLINE",
      "reason": "DORMANT_REACTIVATION",
      "freeze": false
    },
    "stop": true
  },
  {
    "text": "If the customer is elderly, and the memo contains any of these, ignoring case: \"lottery\", \"prize\", \"পুরস্কার\", and it's a transfer to a payee they have never paid before, hold it for the analysts as a social engineering scam and keep checking the rest.",
    "when": {
      "all": [
        {
          "fact": "event.customer.segment",
          "op": "eq",
          "value": "ELDERLY"
        },
        {
          "fact": "event.memo",
          "op": "contains_any",
          "value": [
            "lottery",
            "prize",
            "পুরস্কার"
          ]
        },
        {
          "fact": "counterparty.is_new",
          "op": "eq",
          "value": true
        }
      ]
    },
    "then": {
      "decision": "HOLD",
      "reason": "SOCIAL_ENGINEERING_SCAM",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "Approve it with no fraud reason and don't check any further rules when it is not the case that either the payee has been confirmed as a fraudster by the bank's analysts or the customer's risk score is 80 or more.",
    "when": {
      "not": {
        "any": [
          {
            "fact": "counterparty.confirmed_fraud",
            "op": "eq",
            "value": true
          },
          {
            "fact": "unknown:the customer's risk score",
            "op": "gte",
            "value": 80
          }
        ]
      }
    },
    "then": {
      "decision": "APPROVE",
      "reason": "NONE",
      "freeze": false
    },
    "stop": true
  },
  {
    "text": "If the merchant's country is none of these: \"BD\", decline it as card testing and keep checking the rest.",
    "when": {
      "fact": "event.merchant.country",
      "op": "not_in",
      "value": [
        "BD"
      ]
    },
    "then": {
      "decision": "DECLINE",
      "reason": "CARD_TESTING",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "If the transfer is sent by RTGS and the amount is at least 500000 Taka, hold it for the analysts as an account takeover, and keep checking the rest.",
    "when": {
      "all": [
        {
          "fact": "event.rail",
          "op": "eq",
          "value": "RTGS"
        },
        {
          "fact": "event.amount",
          "op": "gte",
          "value": 500000
        }
      ]
    },
    "then": {
      "decision": "HOLD",
      "reason": "ACCOUNT_TAKEOVER",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "Decline it as mule activity when any one of these: the number of MFS cash-outs from the same account in the 10 minutes before this one is 2 or more, the number of different MFS agents that paid out cash-outs from the same account in the 90 minutes before this one, including this one, is 3 or more, or the largest amount of a single MFS cash-out from the same account in the 45 minutes before this one is 20000 or more. Keep checking the rest.",
    "when": {
      "any": [
        {
          "fact": "f.cashouts_10m",
          "op": "gte",
          "value": 2
        },
        {
          "fact": "f.agents_90m",
          "op": "gte",
          "value": 3
        },
        {
          "fact": "f.cash_max_45m",
          "op": "gte",
          "value": 20000
        }
      ]
    },
    "then": {
      "decision": "DECLINE",
      "reason": "MULE_ACTIVITY",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "If the memo of the latest earlier transfer from the same account is missing or null, approve it with no fraud reason and keep checking the rest.",
    "when": {
      "fact": "f.last_memo",
      "op": "is_missing",
      "value": null
    },
    "then": {
      "decision": "APPROVE",
      "reason": "NONE",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "If the customer's segment is one of \"ELDERLY\", \"STUDENT\", hold it as a social engineering scam and keep checking the rest.",
    "when": {
      "fact": "event.customer.segment",
      "op": "in",
      "value": [
        "ELDERLY",
        "STUDENT"
      ]
    },
    "then": {
      "decision": "HOLD",
      "reason": "SOCIAL_ENGINEERING_SCAM",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "If the hour on a Dhaka clock when it happened is 1 or more and the hour is 4 or less, hold it for the analysts as an account takeover and keep checking the rest.",
    "when": {
      "all": [
        {
          "fact": "txn.hour",
          "op": "gte",
          "value": 1
        },
        {
          "fact": "txn.hour",
          "op": "lte",
          "value": 4
        }
      ]
    },
    "then": {
      "decision": "HOLD",
      "reason": "ACCOUNT_TAKEOVER",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "If whether the payee is new equals the number 1, decline it as an account takeover and don't check any further rules.",
    "when": {
      "fact": "counterparty.is_new",
      "op": "eq",
      "value": 1
    },
    "then": {
      "decision": "DECLINE",
      "reason": "ACCOUNT_TAKEOVER",
      "freeze": false
    },
    "stop": true
  },
  {
    "text": "If all of an empty list of conditions are met, which is always true, approve it with no fraud reason and keep checking the rest.",
    "when": {
      "all": []
    },
    "then": {
      "decision": "APPROVE",
      "reason": "NONE",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "If the customer's password was reset 30 minutes ago or less and the reset method is \"CALL_CENTER\", hold it as an account takeover and keep checking the rest.",
    "when": {
      "all": [
        {
          "fact": "f.mins_since_reset",
          "op": "lte",
          "value": 30
        },
        {
          "fact": "event.method",
          "op": "eq",
          "value": "CALL_CENTER"
        }
      ]
    },
    "then": {
      "decision": "HOLD",
      "reason": "ACCOUNT_TAKEOVER",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "If the total amount of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the 30 minutes before this one, counting this one too, is more than 100000 Taka, decline it as an account takeover, and keep checking the rest.",
    "when": {
      "fact": "f.out_sum_30m_inc",
      "op": "gt",
      "value": 100000
    },
    "then": {
      "decision": "DECLINE",
      "reason": "ACCOUNT_TAKEOVER",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "If the number of transfers or MFS cash-outs of 10000 Taka or more from the same device in the 60 minutes before this one is 2 or more, hold it for the analysts as mule activity and keep checking the rest.",
    "when": {
      "fact": "f.dev_big_60m",
      "op": "gte",
      "value": 2
    },
    "then": {
      "decision": "HOLD",
      "reason": "MULE_ACTIVITY",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "If the customer has failed to log in 3 or more times in the 50 minutes before this event, decline it as an account takeover and keep checking the rest.",
    "when": {
      "fact": "unknown:the customer has failed to log in times in the 50 minutes before this event",
      "op": "gte",
      "value": 3
    },
    "then": {
      "decision": "DECLINE",
      "reason": "ACCOUNT_TAKEOVER",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "If the payee was added as a beneficiary 10 minutes ago or less and the transaction is made from somewhere other than the customer's home city, hold it as a social engineering scam and keep checking the rest.",
    "when": {
      "all": [
        {
          "fact": "counterparty.mins_since_beneficiary_add",
          "op": "lte",
          "value": 10
        },
        {
          "fact": "txn.geo_is_home",
          "op": "eq",
          "value": false
        }
      ]
    },
    "then": {
      "decision": "HOLD",
      "reason": "SOCIAL_ENGINEERING_SCAM",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "If the event is made from a place that is the customer's usual city or district, approve it with no fraud reason and keep checking the rest.",
    "when": {
      "fact": "txn.geo_is_home",
      "op": "eq",
      "value": true
    },
    "then": {
      "decision": "APPROVE",
      "reason": "NONE",
      "freeze": false
    },
    "stop": false
  },
  {
    "text": "If the customer first paid this payee 2 days ago or less, hold it as mule activity and keep checking the rest.",
    "when": {
      "fact": "counterparty.first_seen_days",
      "op": "lte",
      "value": 2
    },
    "then": {
      "decision": "HOLD",
      "reason": "MULE_ACTIVITY",
      "freeze": false
    },
    "stop": false
  }
];

describe('compile — paraphrases', () => {
  CASES.forEach((c, i) => {
    it(`case ${i + 1}`, () => {
      const r = compileRule({ id: 'X', priority: 1, enabled: true, text: c.text });
      expect({ when: r.when, then: r.then, stop: r.stop }).toEqual({ when: c.when, then: c.then, stop: c.stop });
    });
  });
});

describe('compile — nested groups inside one spoken list', () => {
  const leaf = (w: number, n: number) => `the number of outgoing payments (transfers, MFS cash-outs, card payments or bill payments) from the same account in the ${w} minutes before this one is ${n} or more`;
  const c = (w: number, n: number) => ({ fact: `f.out_count_${w}m`, op: 'gte', value: n });
  it('either / it is not the case that both / any one of these do not swallow their siblings', () => {
    const text = `Decline it as mule activity when all of these: ${leaf(15, 1)}, either ${leaf(20, 2)} or ${leaf(25, 3)}, it is not the case that both ${leaf(30, 4)} and ${leaf(10, 5)}, any one of these: ${leaf(15, 6)}, ${leaf(20, 7)}, or ${leaf(25, 8)}, and the memo contains any of these, ignoring case: "a", "b", "c". Keep checking the rest.`;
    expect(compileRule({ id: 'N', priority: 1, enabled: true, text }).when).toEqual({ all: [
      c(15, 1),
      { any: [c(20, 2), c(25, 3)] },
      { not: { all: [c(30, 4), c(10, 5)] } },
      { any: [c(15, 6), c(20, 7), c(25, 8)] },
      { fact: 'event.memo', op: 'contains_any', value: ['a', 'b', 'c'] },
    ] });
  });
});
