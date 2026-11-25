import assert from "node:assert/strict";
import { runtimeGrant, signRuntimeIdentity } from "../lib/salesforce/runtimeGrant";

async function test() {
  process.env.SF_CLIENT_SECRET = "local-test";
  const instance = "https://example.my.salesforce.com";
  process.env.SF_AGENT_LOGIN_URL = instance;
  const banker = { access_token: "test", issued_at: Date.now(), user_id: "user", instance_url: instance };
  const signed = { ...banker, runtimeProof: signRuntimeIdentity(banker) };
  let requests = 0;
  global.fetch = async () => {
    requests++;
    return Response.json({ access_token: "service-test", instance_url: instance, id: instance + "/id/org/user" });
  };
  for (const changed of [{ runtimeProof: undefined }, { issued_at: 0 }, { user_id: "another" }, { instance_url: "https://other.example" }]) {
    await assert.rejects(runtimeGrant({ ...signed, ...changed }));
  }
  assert.equal(requests, 0);
  assert.deepEqual(await runtimeGrant(signed), { bearer: "service-test", instance });
  const other = { ...banker, user_id: "other" };
  await assert.rejects(runtimeGrant({ ...other, runtimeProof: signRuntimeIdentity(other) }), /run-as/);
  assert.equal(requests, 1);
  console.log("Runtime grant identity, org, tamper and cache checks passed.");
}
void test();
