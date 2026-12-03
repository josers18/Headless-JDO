// Run with node --require tsx/cjs scripts/test-approved-update.cjs
const assert = require("node:assert/strict");
const {approvedUpdate} = require("../lib/salesforce/approvedUpdate.ts");
const {signRuntimeIdentity} = require("../lib/salesforce/runtimeGrant.ts");
const {submitDraftAction} = require("../lib/client/submitDraftAction.tsx");

async function test() {
  process.env.SF_CLIENT_SECRET = "local-test";
  const identity = {instance_url:"https://example.invalid",access_token:"banker",user_id:"005123456789012",issued_at:Date.now()};
  const banker = {...identity,runtimeProof:signRuntimeIdentity(identity)};
  const action = {kind:"update",id:"draft",target_object:"Opportunity",target_id:"006123456789012",
    title:"Move to negotiation",body:"Change the opportunity stage to Negotiation/Review."};
  const fields = {StageName:"Negotiation/Review"};
  const saved = new Map(), writes = [];
  const store = {
    async set(key,value,expires,ttl) {assert.equal(expires,"EX");assert.equal(ttl,600);saved.set(key,value);},
    async getdel(key) {const value = saved.get(key);saved.delete(key);return value;}
  };
  const prepare = async () => fields;
  const write = async (...args) => {writes.push(args);return null;};
  const run = (draft,reviewId,owner=banker) => approvedUpdate(draft,owner,reviewId,store,prepare,write);
  const initial = await run(action);
  assert.equal(initial.status,202);
  const {review} = await initial.json();
  assert.deepEqual(review.fields,fields);
  const otherIdentity = {...identity, user_id:"005223456789012"};
  assert.equal((await run(action,review.id,{...otherIdentity,runtimeProof:signRuntimeIdentity(otherIdentity)})).status,409);
  assert.equal((await run({...action,body:"Alter amount"},review.id)).status,409);
  assert.equal((await run({...action,target_id:"006223456789012"},review.id)).status,409);
  assert.equal(writes.length,0);
  const attempts = await Promise.all([run(action,review.id),run(action,review.id)]);
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
  assert.deepEqual(writes,[["platform.sobject-all","updateSobjectRecord",
    {"sobject-name":"Opportunity",id:action.target_id,body:fields},banker.access_token]]);
  let posts=0;
  global.fetch = async (_url,init) => {
    posts++;
    const body = JSON.parse(init.body);
    // Client-supplied additions cannot change the server-stored patch.
    return run({...body.action,fields:{Amount:0}},body.reviewId);
  };
  assert.equal(await submitDraftAction(action,async view => {assert.deepEqual(view.fields,fields);return false;}),null);
  assert.equal(posts,1);
  assert.equal(writes.length,1);
  assert.equal((await submitDraftAction(action,async view => {assert.deepEqual(view.fields,fields);return true;})).status,200);
  assert.equal(posts,3);
  assert.equal(writes.length,2);
  assert.deepEqual(writes[1][2].body, fields);
  console.log("Record update previews, cancellation, field and target binding, identity isolation and single-use approval passed.");
}
test().catch(error => {console.error(error);process.exitCode=1;});
