// Run with node --require tsx/cjs scripts/test-mcp-routing.cjs
const assert = require("node:assert/strict");
const {Client} = require("@modelcontextprotocol/sdk/client/index.js");
const bankerPath = require.resolve("../lib/salesforce/token.ts");
require.cache[bankerPath] = {loaded:true,exports:{getTokenCookie:async () => null,ensureFreshToken:async () => ({access_token:"signed-in-test"})}};

const {POST} = require("../app/api/sf/entity-by-names/route.ts");
const {connectMcpClients} = require("../lib/mcp/client.ts");
const {crmRows, withJdoReadSession} = require("../lib/mcp/jdoOperations.ts");

const account = {Id:"001123456789012",Name:"Taylor Sand",PersonContactId:"003123456789012"};
const contact = {Id:"003123456789012",Name:"Taylor Sand"};
const other = {Id:"003223456789012",Name:"Taylor Sand"};
let created = 0, closed = 0, calls = [], exact = [], prefix = [], search = [];
Client.prototype.connect = async function () {created++;};
Client.prototype.close = async function () {closed++;};
Client.prototype.listTools = async function () {
  return {tools:["soqlQuery","find","getUserInfo","updateSobjectRecord","createSobjectRecord","deleteSobjectRecord"]
    .map(name => ({name,inputSchema:{type:"object"}}))};
};
Client.prototype.callTool = async function ({name,arguments:args}) {
  calls.push(name);
  if (name === "find") return {structuredContent:{searchRecords:search}};
  if (["createSobjectRecord","updateSobjectRecord"].includes(name)) return {content:[{type:"text",text:'{"success":true}'}]};
  const rows = args.q.includes(" LIKE ") ? prefix : exact;
  const idPrefix = args.q.includes("FROM Contact") ? "003" : "001";
  return {structuredContent:{records:rows.filter(row => row.Id.startsWith(idPrefix))}};
};

async function resolve(names) {
  created = closed = 0;
  calls = [];
  const request = new Request("https://example.invalid/api/sf/entity-by-names",
    {method:"POST",body:JSON.stringify({names})});
  const result = await (await POST(request)).json();
  assert.equal(created,1);
  assert.equal(closed,1);
  return result.entities.map(row => row.client_id);
}

async function test() {
  delete process.env.SF_ENTITY_FIND_ENABLED;
  exact = [account,contact];
  assert.deepEqual(await resolve(["Taylor Sand"]),[account.Id]);
  assert.deepEqual(calls,["soqlQuery","soqlQuery"]);
  exact.push(other);
  assert.deepEqual(await resolve(["Taylor Sand"]),[]);
  assert.equal(calls.length,2);
  exact = [];
  search = [account,contact];
  assert.deepEqual(await resolve(["Taylor"]),[account.Id]);
  assert.equal(calls.length,3);
  search.push(other);
  assert.deepEqual(await resolve(["Taylor"]),[]);
  search = [];
  prefix = [account];
  assert.deepEqual(await resolve(["Tay"]),[account.Id]);
  assert.equal(calls.length,5);
  prefix = [];
  assert.deepEqual(await resolve(["Invisible"]),[]);
  process.env.SF_ENTITY_FIND_ENABLED = "false";
  prefix = [account];
  assert.deepEqual(await resolve(["Tay"]),[account.Id]);
  assert.equal(calls.length,4);
  assert.ok(!calls.includes("find"));

  created = closed = 0;
  await withJdoReadSession(async () => {
    await crmRows("banker", "SELECT Id FROM Account");
    const registry = await connectMcpClients({salesforceToken:"banker",toolScope:{salesforce_crm:["soqlQuery"]}});
    assert.deepEqual((await registry.listAllTools()).map(tool => tool.name), ["soqlQuery"]);
    await assert.rejects(registry.callTool("salesforce_crm__find",{}), /unknown tool/);
    await registry.close();
    assert.equal(closed,0);
    assert.equal(created,1);
    await crmRows("another-banker", "SELECT Id FROM Account");
    assert.equal(created,2);
  });
  assert.equal(closed,2);

  const draft = {kind:"call", target_object:"Account",target_id:account.Id,title:"Call script",body:"Discuss options"};
  const write = await connectMcpClients({salesforceToken:"banker",approvedWrite:true,approvedDraft:draft,
    toolScope:{salesforce_crm:["createSobjectRecord"]}});
  assert.deepEqual((await write.listAllTools()).map(tool => tool.name), ["createSobjectRecord"]);
  const tool = "salesforce_crm__createSobjectRecord";
  const body = {WhatId:account.Id,Subject:draft.title,Description:draft.body};
  await assert.rejects(write.callTool(tool,{"sobject-name":"Case",body}), /approved draft/);
  await assert.rejects(write.callTool(tool,{"sobject-name":"Task",body:{...body,WhatId:other.Id}}), /approved draft/);
  await write.callTool(tool,{"sobject-name":"Task",body});
  await assert.rejects(write.callTool(tool,{"sobject-name":"Task",body}), /approved draft/);
  await write.close();

  const updateDraft = {kind:"update",target_object:"Opportunity",target_id:"006123456789012",
    title:"Move to negotiation",body:"Change this opportunity stage to Negotiation/Review."};
  const update = await connectMcpClients({salesforceToken:"banker",approvedWrite:true,approvedDraft:updateDraft,
    toolScope:{salesforce_crm:["updateSobjectRecord"]}});
  const params = {"sobject-name":"Opportunity",id:updateDraft.target_id,body:{StageName:"Negotiation/Review"}};
  await assert.rejects(update.callTool("salesforce_crm__updateSobjectRecord",{...params,id:other.Id}), /approved draft/);
  await assert.rejects(update.callTool("salesforce_crm__updateSobjectRecord",params), /approved draft/);
  await update.close();
  console.log("Entity coverage, ambiguity, fallback, server/tool scopes, approved write binding and request connection ownership passed.");
}
test().catch(error => {console.error(error);process.exitCode=1;});
