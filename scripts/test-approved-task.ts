import assert from "node:assert/strict";
import { createApprovedTask } from "../lib/salesforce/approvedTask";
import { signRuntimeIdentity } from "../lib/salesforce/runtimeGrant";
import { TaskSubmissionRejected, type createCrmTask } from "../lib/mcp/jdoOperations";
import type { DraftAction } from "../types/horizon";

async function test() {
  process.env.SF_CLIENT_SECRET = "local-test";
  const identity = {access_token:"banker",user_id:"005123456789012",instance_url:"https://example.invalid",issued_at:Date.now()};
  const banker = {...identity, runtimeProof:signRuntimeIdentity(identity)};
  const action: DraftAction = {id:"approved",kind:"task",title:"Call client",body:"Review the plan.",
    target_object:"Account",target_id:"001123456789012",confidence:90};
  const stored = new Map<string,string>();
  const receipts = {
    async get(key:string) {return stored.get(key) ?? null;},
    async set(key:string, value:string, mode?:"NX") {
      if (mode === "NX" && stored.has(key)) return null;
      stored.set(key,value);
      return "OK";
    },
    async del(key:string) {return Number(stored.delete(key));},
  };
  let count = 0;
  const savedId = "00T123456789012";
  const submit: typeof createCrmTask = async (bearer, fields) => {
    count++;
    assert.equal(bearer, identity.access_token);
    assert.deepEqual(fields, {WhatId:action.target_id, OwnerId:identity.user_id, Subject:action.title, Description:action.body});
    return savedId;
  };
  const twice = await Promise.all([createApprovedTask(action,banker,receipts,submit),createApprovedTask(action,banker,receipts,submit)]);
  assert.ok(twice.some(response => response.ok));
  const replay = await createApprovedTask(action,banker,receipts,submit);
  assert.equal(JSON.parse((await replay.json()).result).id,savedId);
  assert.equal(count,1);

  const uncertain = {...action, id:"timeout"};
  const timedOut = await createApprovedTask(uncertain,banker,receipts,async () => {count++; throw Error("no response");});
  assert.equal(timedOut.status,502);
  assert.equal((await createApprovedTask(uncertain,banker,receipts,submit)).status,409);
  assert.equal(count,2);
  const rejected = {...action, id:"explicit-rejection"};
  await createApprovedTask(rejected,banker,receipts,async () => {throw new TaskSubmissionRejected("rejected");});
  assert.equal((await createApprovedTask(rejected,banker,receipts,submit)).status,200);
  assert.equal(count,3);
  const mismatched = {...action, target_object:"Contact" as const};
  assert.equal((await createApprovedTask(mismatched,banker,receipts,submit)).status,400);
  assert.equal((await createApprovedTask(action,{...banker,user_id:"005223456789012"},receipts,submit)).status,401);
  assert.equal((await createApprovedTask(action,banker,null,submit)).status,503);
  const contact = {...mismatched, target_id:"003123456789012"};
  await createApprovedTask(contact,banker,receipts,async (_token,fields) => {
    assert.equal(fields.WhoId,contact.target_id);
    assert.equal(fields.WhatId,undefined);
    return savedId;
  });
  assert.equal(count,3);
  console.log("Approved task concurrency, retries, receipt replay, identity and target validation passed.");
}
test().catch(error => {console.error(error);process.exitCode=1;});
