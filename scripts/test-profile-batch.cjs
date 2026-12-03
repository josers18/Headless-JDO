// Run with node -r tsx/cjs scripts/test-profile-batch.cjs
const assert = require("node:assert/strict");
const opsPath = require.resolve("../lib/mcp/jdoOperations.ts");
require(opsPath);
const operations = {};
require.cache[opsPath].exports = operations;
const { readProfileSections } = require("../lib/salesforce/profilePreview.ts");
const id = "001aaaaaaaaaaaa";
const accountKey = "FinServ__ClientFinancialAccounts__r";
const householdKey = "FinServ__HouseholdFinancialGoals__r";
const ownerKey = "FinServ__ClientFinancialGoals__r";
const records = rows => ({ done: true, records: rows });
const goals = start => Array.from({ length: 15 }, (_, i) => {
  const day = String(start + i).padStart(2, "0");
  return { Id: "goal" + day, Name: day, LastModifiedDate: "2026-11-" + day };
});
const parent = { Id: id, [accountKey]: null, [householdKey]: records(goals(1)), [ownerKey]: records(goals(16)) };
const reads = [];
operations.withJdoReadSession = fn => fn();
operations.dispatchRead = async (_, path) => path.endsWith("/query") ? { records: [parent] } : {
  records: { [id]: { recordTypeId: "rt", fields: {} } },
  layouts: { Account: { rt: { Full: { View: { sections: [] } } } } }
};
operations.crmRows = async (_, query) => {
  reads.push(query);
  if (query.includes(" FROM PersonLifeEvent ")) return [{ Id: "event" }];
  if (query.includes(" FROM FinServ__FinancialAccount__c ")) return [{ Id: "account" }];
  throw Error("Goals unavailable");
};
async function check() {
  const read = () => readProfileSections(id, { access_token: "fixture" }, new AbortController().signal);
  const complete = await read();
  assert.deepEqual(complete.unavailable, []);
  assert.deepEqual(complete.lists[0].rows.map(row => row.id),
    Array.from({ length: 20 }, (_, i) => "goal" + (30 - i)));
  assert.equal(reads.length, 1);
  parent[accountKey] = { done: false, records: [] };
  delete parent[ownerKey];
  const partial = await read();
  assert.deepEqual(partial.unavailable, ["Financial goals"]);
  assert.deepEqual(partial.lists.map(list => list.rows[0].id), ["account", "event"]);
  console.log("Profile merge, empty relationship, truncated response and per-section recovery passed.");
}
check().catch(err => { console.error(err); process.exitCode = 1; });
