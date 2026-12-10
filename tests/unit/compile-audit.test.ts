// Wordings found by the independent spec audit (docs/test-report.md). Each must compile to the tree shown.
import { describe, expect, it } from 'vitest';
import { compileRule } from '../../src/modules/rules/compile.js';

const CASES: Array<[string, unknown, boolean, boolean]> = [
  ['If the transfer was made from "Chittagong" and the amount is 20000 or more, hold it as mule activity and keep checking the rest.', {"all":[{"fact":"event.geo","op":"eq","value":"Chittagong"},{"fact":"event.amount","op":"gte","value":20000}]}, false, false],
  ['If it is a transfer and the amount is 1000 or more, hold it as mule activity and keep checking the rest.', {"all":[{"fact":"event.type","op":"eq","value":"TRANSFER"},{"fact":"event.amount","op":"gte","value":1000}]}, false, false],
  ['If the bill is for "ELECTRICITY" and the amount is 20000 or more, hold it as mule activity and keep checking the rest.', {"all":[{"fact":"event.biller_category","op":"eq","value":"ELECTRICITY"},{"fact":"event.amount","op":"gte","value":20000}]}, false, false],
  ["If the payee's first-seen date is missing or null and the payee is new, hold it as mule activity and keep checking the rest.", {"all":[{"fact":"event.counterparty.first_seen","op":"is_missing","value":null},{"fact":"counterparty.is_new","op":"eq","value":true}]}, false, false],
  ['If the same device made 2 or more transfers or MFS cash-outs of 10000 Taka or more in the 60 minutes before this one, hold it as mule activity and keep checking the rest.', {"fact":"f.dev_big_60m","op":"gte","value":2}, false, false],
  ['If the number of different accounts that sent transfers to the same payee account in the 60 minutes before this one, not counting this one, is 4 or more, hold it as mule activity and keep checking the rest.', {"fact":"f.payers_60m","op":"gte","value":4}, false, false],
  ['If the number of different accounts that sent transfers to the same payee account in the 60 minutes before this one, without counting this one, is 4 or more, hold it as mule activity and keep checking the rest.', {"fact":"f.payers_60m","op":"gte","value":4}, false, false],
  ['If the number of different accounts that sent transfers to the same payee account in the 15 minutes before this one is 3 or more, with this transfer counted as well, decline it as mule activity and keep checking the rest.', {"fact":"f.senders_15m","op":"gte","value":3}, false, false],
  ['If the largest card payment on the same card in the 120 minutes before this one, the current one also counting, is 9000 or more, hold it as card testing and keep checking the rest.', {"fact":"f.card_max_120m","op":"gte","value":9000}, false, false],
  ['If the number of card payments made with the same card whose amount is 100 Taka or less in the 10 minutes before this one is at least 3, hold it as card testing and keep checking the rest.', {"fact":"f.small_card_10m","op":"gte","value":3}, false, false],
  ['If the number of card payments made with the same card whose amount is at most 100 Taka in the 10 minutes before this one is at least 3, hold it as card testing and keep checking the rest.', {"fact":"f.small_card_10m","op":"gte","value":3}, false, false],
  ['If the amount is 5000 or more, decline it as mule activity; no further rules should be checked.', {"fact":"event.amount","op":"gte","value":5000}, false, true],
  ['If the amount is 5000 or more, decline it as mule activity and check no further rules.', {"fact":"event.amount","op":"gte","value":5000}, false, true],
  ["If the amount is 5000 or more, decline it as an account takeover and freeze the customer's account. Don't check any further rules.", {"fact":"event.amount","op":"gte","value":5000}, true, true],
  ['If the entry mode is something other than online, hold it as card testing and keep checking the rest.', {"fact":"event.entry_mode","op":"neq","value":"ONLINE"}, false, false],
  ["If the customer's segment is not equal to elderly, hold it as card testing and keep checking the rest.", {"fact":"event.customer.segment","op":"neq","value":"ELDERLY"}, false, false],
  ["If the customer's segment is none of these: elderly, student, hold it as card testing and keep checking the rest.", {"fact":"event.customer.segment","op":"not_in","value":["ELDERLY","STUDENT"]}, false, false],
  ["If the customer's age band is none of these: 18-25, 26-35, hold it as card testing and keep checking the rest.", {"fact":"event.customer.age_band","op":"not_in","value":["18-25","26-35"]}, false, false],
  ['If the customer\'s own account is "A-113", hold it as card testing and keep checking the rest.', {"fact":"event.account_id","op":"eq","value":"A-113"}, false, false],
  ['If the customer is "C-113", hold it as card testing and keep checking the rest.', {"fact":"event.customer.id","op":"eq","value":"C-113"}, false, false],
  ['If the number of days since the customer was last active is 90 or more, hold it as a dormant reactivation and keep checking the rest.', {"fact":"event.customer.last_active_days","op":"gte","value":90}, false, false],
  ["If the transfer was made in a different city than the customer's home city, hold it as mule activity and keep checking the rest.", {"fact":"txn.geo_is_home","op":"eq","value":false}, false, false],
  ['If whether the event was made in the customer\'s home city equals the string "true", hold it as mule activity and keep checking the rest.', {"fact":"txn.geo_is_home","op":"eq","value":"true"}, false, false],
  ['If at least one of an empty list of conditions is met, which is never true, hold it as mule activity and keep checking the rest.', {"any":[]}, false, false],
  ['If any one of an empty list of conditions is met, which is never true, hold it as mule activity and keep checking the rest.', {"any":[]}, false, false],
  ['If the device the customer moved the account to in their latest device change is "D-1", hold it as an account takeover and keep checking the rest.', {"fact":"f.new_device","op":"eq","value":"D-1"}, false, false],
  ["If the customer's latest SIM swap was 0 minutes ago, hold it as an account takeover and keep checking the rest.", {"fact":"f.mins_since_sim_swap","op":"eq","value":0}, false, false],
  ['If the customer is 60 or older, hold it as a social engineering scam and keep checking the rest.', {"fact":"event.customer.age_band","op":"eq","value":"60+"}, false, false],
];

describe('compiler: audit wordings', () => {
  it.each(CASES)('%s', (text, when, freeze, stop) => {
    const r = compileRule({ id: 'R', priority: 1, enabled: true, text });
    expect(r.when).toEqual(when);
    expect(r.then.freeze).toBe(freeze);
    expect(r.stop).toBe(stop);
  });
});
