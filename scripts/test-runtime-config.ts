import assert from "node:assert/strict";
import { samplingParams } from "../lib/inference/bedrock";
import { modelIdFor, resolveInferenceBackend } from "../lib/llm/inferenceClients";
import { loadModelCatalog } from "../lib/salesforce/modelCatalog";
import { parseToolName } from "../lib/mcp/tools";

async function main() {
  process.env.INFERENCE_PROVIDER = "bedrock";
  assert.equal(resolveInferenceBackend({}), "bedrock");
  const model = modelIdFor("bedrock");
  assert.deepEqual(samplingParams(model, true, 1024, 0.2), {
    max_completion_tokens: 1024, reasoning_effort: "none",
  });
  assert.equal(samplingParams(model, false).reasoning_effort, "medium");
  assert.equal(parseToolName("account_snapshot__getAccountSnapshot")?.server, "account_snapshot");
  const base = { status: "Enabled", visibility: "Shown", capability: "ChatCompletion", namespace: "sfdc_ai", label: "First model", name: "First" };
  const originalFetch = globalThis.fetch;
  let pages = 0;
  try {
    globalThis.fetch = async input => {
      const offset = new URL(String(input)).searchParams.get("offset");
      assert.equal(offset, pages === 0 ? "0" : "3");
      pages++;
      return Response.json(pages === 1 ? {
        totalSize: 4, nextPageUrl: "/next", configuredModels: [base, { ...base, name: "Hidden", visibility: "Hidden" }, { ...base, name: "Old", status: "Rerouted" }],
      } : { totalSize: 4, configuredModels: [{ ...base, namespace: "", name: "Custom", label: "Custom model" }] });
    };
    assert.deepEqual((await loadModelCatalog("https://example.invalid", "test")).map(m => m.id), ["Custom", "sfdc_ai__First"]);
    assert.equal(pages, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
  console.log("Runtime configuration and paginated model discovery passed.");
}

main().catch(e => { console.error(e); process.exitCode = 1; });
