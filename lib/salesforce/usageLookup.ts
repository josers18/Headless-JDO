import { headers } from "next/headers";
import { AsyncLocalStorage } from "node:async_hooks";
import { activityChannel } from "@/lib/serverActivity";
import { getRedis } from "@/lib/redis";

export const inferenceRun = new AsyncLocalStorage<string>();
export const runIdPattern = /^[a-f0-9-]{36}$/i;
const identifier = /^[a-zA-Z0-9_-]{1,128}$/;
type Source = "session" | "trace" | "generation";
export async function rememberUsage(source: Source, value: unknown) {
  if (typeof value !== "string" || !identifier.test(value)) return;
  try {
    const id = inferenceRun.getStore() ?? (await headers()).get("x-horizon-run");
    const channel = await activityChannel(), redis = getRedis();
    if (!id || !runIdPattern.test(id) || !channel || !redis) return;
    const key = channel + ":usage:" + id;
    await redis.multi().sadd(key, source + ":" + value).expire(key, 86400).exec();
  } catch { /* Telemetry must not interrupt generation. */ }
}

export async function lookupUsage(refs: string[], instance: string, bearer: string) {
  let inputTokens = 0, outputTokens = 0;
  for (const source of ["session", "trace", "generation"] as const) {
    const ids = refs.filter(ref => ref.startsWith(source + ":")).map(ref => ref.slice(source.length + 1));
    if (!ids.length) continue;
    if (!ids.every(id => identifier.test(id))) return null;
    const values = ids.map(id => "'" + id + "'").join(",");
    const column = source === "trace" ? "TelemetryTraceIdentifier__c" : "AiAgentSessionId__c";
    const sql = source === "generation"
      ? "SELECT g.Id__c, q.PromptTokenCount__c, q.CompletionTokenCount__c FROM GenAiResponseGeneration_std__dlm g JOIN GenAiGatewayResponse_std__dlm r ON r.Id__c = g.AiGatewayResponseId__c JOIN GenAiGatewayRequest_std__dlm q ON q.Id__c = r.AiGatewayRequestId__c WHERE g.Id__c IN (" + values + ")"
      : "SELECT " + column + ", PromptInputTokenCount__c, PromptCompletionTokenCount__c FROM AiAgentGenerativeAiUsage_std__dlm WHERE " + column + " IN (" + values + ") AND ModelProviderModelName__c IS NOT NULL";
    const response = await fetch(new URL("/services/data/v68.0/ssot/query-sql", instance), {
      method:"POST", cache:"no-store", signal:AbortSignal.timeout(12000),
      headers:{Authorization:"Bearer " + bearer,"Content-Type":"application/json"}, body:JSON.stringify({sql}),
    });
    if (!response.ok) throw Error("Data 360 usage lookup returned HTTP " + response.status);
    const {data} = await response.json();
    const seen = new Set<string>();
    for (const [id,i,o] of data ?? []) {
      if (i == null || o == null || !Number.isFinite(Number(i)) || !Number.isFinite(Number(o))) return null;
      seen.add(String(id));
      inputTokens += Number(i); outputTokens += Number(o);
    }
    if (!ids.every(id => seen.has(id))) return null;
  }
  return refs.length ? {inputTokens, outputTokens, exact:true} : null;
}
