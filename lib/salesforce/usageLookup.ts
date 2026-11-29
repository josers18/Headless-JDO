import { headers } from "next/headers";
import { AsyncLocalStorage } from "node:async_hooks";
import { activityChannel } from "@/lib/serverActivity";
import { getRedis } from "@/lib/redis";

export const inferenceRun = new AsyncLocalStorage<string>();
export const runIdPattern = /^[a-f0-9-]{36}$/i;
const identifier = /^[a-zA-Z0-9_-]{1,128}$/;
type Source = "session" | "trace" | "generation" | "modelCall";
export async function rememberModelCall(response:Response,body:{id?:string;generationDetails?:{generations?:{id?:string}[]}},sentTrace:string) {
  const ids = [body.generationDetails?.generations?.[0]?.id,body.id,response.headers.get("x-request-id"),
    response.headers.get("x-trace-id"),response.headers.get("x-b3-traceid"),response.headers.get("traceparent")?.split("-")[1],sentTrace]
    .filter((id):id is string => typeof id==="string" && identifier.test(id));
  if(ids.length) await rememberUsage("modelCall", [...new Set(ids)].join(","));
}
export async function rememberUsage(source: Source, value: unknown) {
  if (typeof value !== "string" || !(source==="modelCall" ? value.split(",").every(id=>identifier.test(id)) : identifier.test(value))) return;
  try {
    const id = inferenceRun.getStore() ?? (await headers()).get("x-horizon-run");
    const channel = await activityChannel(), redis = getRedis();
    if (!id || !runIdPattern.test(id) || !channel || !redis) return;
    const key = channel + ":usage:" + id;
    await redis.multi().sadd(key, source + ":" + value).expire(key, 86400).exec();
  } catch { /* Telemetry must not interrupt generation. */ }
}

export async function lookupUsage(refs: string[], instance: string, bearer: string): Promise<{inputTokens:number;outputTokens:number;exact:true;models:{model:string;inputTokens:number;outputTokens:number}[]}|null> {
  let inputTokens = 0, outputTokens = 0;
  const models=new Map<string,{model:string;inputTokens:number;outputTokens:number}>();
  function addModel(name:unknown,input:number,output:number) {
    if (typeof name !== "string" || !name) return;
    const row=models.get(name) ?? {model:name,inputTokens:0,outputTokens:0};
    row.inputTokens+=input;row.outputTokens+=output;models.set(name,row);
  }
  async function rows(sql:string) {
    const response = await fetch(new URL("/services/data/v68.0/ssot/query-sql", instance), {
      method:"POST", cache:"no-store", signal:AbortSignal.timeout(12000),
      headers:{Authorization:"Bearer " + bearer,"Content-Type":"application/json"}, body:JSON.stringify({sql}),
    });
    if (!response.ok) throw Error("Data 360 usage lookup returned HTTP " + response.status);
    return (await response.json()).data as unknown[][] | undefined;
  }
  for(const ref of refs.filter(ref=>ref.startsWith("modelCall:"))) {
    const ids = ref.slice(10).split(",");
    if(!ids.every(id=>identifier.test(id)))return null;
    const values = ids.map(id=>"'"+id+"'").join(",");
    const data=await rows("SELECT PromptInputTokenCount__c, PromptCompletionTokenCount__c, ModelProviderModelName__c FROM AiAgentGenerativeAiUsage_std__dlm WHERE FeatureDescriptorName__c = 'AIPlatformModelsConnectedApp' AND ModelProviderModelName__c IS NOT NULL AND (TelemetryTraceIdentifier__c IN ("+values+") OR RequestIdentifier__c IN ("+values+"))");
    if(!data?.length) {
      const fallback=await lookupUsage(["generation:"+ids[0]],instance,bearer);
      if(!fallback)return null;
      inputTokens+=fallback.inputTokens;outputTokens+=fallback.outputTokens;
    } else for(const [i,o,name] of data) {
      if(i==null || o==null || !Number.isFinite(Number(i)) || !Number.isFinite(Number(o))) return null;
      inputTokens+=Number(i);outputTokens+=Number(o);addModel(name,Number(i),Number(o));
    }
  }
  for (const source of ["session", "trace", "generation"] as const) {
    const ids = refs.filter(ref => ref.startsWith(source + ":")).map(ref => ref.slice(source.length + 1));
    if (!ids.length) continue;
    if (!ids.every(id => identifier.test(id))) return null;
    const values = ids.map(id => "'" + id + "'").join(",");
    const column = source === "trace" ? "TelemetryTraceIdentifier__c" : "AiAgentSessionId__c";
    const sql = source === "generation"
      ? "SELECT g.Id__c, q.PromptTokenCount__c, q.CompletionTokenCount__c FROM GenAiResponseGeneration_std__dlm g JOIN GenAiGatewayResponse_std__dlm r ON r.Id__c = g.AiGatewayResponseId__c JOIN GenAiGatewayRequest_std__dlm q ON q.Id__c = r.AiGatewayRequestId__c WHERE g.Id__c IN (" + values + ")"
      : "SELECT " + column + ", PromptInputTokenCount__c, PromptCompletionTokenCount__c, ModelProviderModelName__c FROM AiAgentGenerativeAiUsage_std__dlm WHERE " + column + " IN (" + values + ") AND ModelProviderModelName__c IS NOT NULL";
    const data=await rows(sql);
    const seen = new Set<string>();
    for (const [id,i,o,name] of data ?? []) {
      if (i == null || o == null || !Number.isFinite(Number(i)) || !Number.isFinite(Number(o))) return null;
      seen.add(String(id));addModel(name,Number(i),Number(o));
      inputTokens += Number(i); outputTokens += Number(o);
    }
    if (!ids.every(id => seen.has(id))) return null;
  }
  return refs.length ? {inputTokens, outputTokens, exact:true,models:[...models.values()]} : null;
}
