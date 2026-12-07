import { estimateTokens } from "./llm/tokenUsageCapture";
import { AsyncLocalStorage } from "node:async_hooks";
import { cookies, headers } from "next/headers";
import { telemetryRunScope } from "@/lib/telemetryRuntime";
import { createHash, randomUUID } from "node:crypto";
import { recordUsage, type UsageEvent } from "./mcp/weeklyUsage";
import { getRedis } from "./redis";
import { getSessionId, getTokenCookie } from "./salesforce/token";

export type McpDispatch = {type:"mcp_dispatch"|"mcp_payload_usage";requestTokens?:number;responseTokens?:number;server:string;tool:string;callId:string};
export const mcpDispatchStream = new AsyncLocalStorage<(event:McpDispatch)=>void>();

type CrmReadStep =
  | {type:"tool_use"; server:"salesforce_crm"; tool:string; callId:string; input:Record<string,unknown>}
  | {type:"tool_result"; server:"salesforce_crm"; tool:string; callId:string; durationMs:number; is_error:boolean; preview:string};
export const crmReadTrail = new AsyncLocalStorage<(step: CrmReadStep) => void>();

const backendProcess=new AsyncLocalStorage<{id:string;caller:string}>();

export function observeMcpTool<T>(server:string, tool:string, fields:Record<string,unknown>, work:()=>Promise<T>, args=fields) {
  return observeBackend(server,tool,fields,work,true,args);
}

export function trackUsage(event: Omit<UsageEvent, "surface">, surface?: string) {
  void (async () => {
    const label = surface ?? await headers().then(h => h.get("x-horizon-surface")).catch(() => null);
    await recordUsage({...event, surface: label || "background"});
  })().catch(() => {});
}

export async function activityChannel() {
  const token = await getTokenCookie();
  if (!token?.access_token) return null;
  return (
    "horizon:activity:" +
    createHash("sha256")
      .update(JSON.stringify([token.access_token, await getSessionId(), ...telemetryRunScope(await cookies())]))
      .digest("hex")
  );
}
export async function observeBackend<T>(
  source: string,
  title: string,
  fields: Record<string, unknown>,
  work: () => Promise<T>,
  mcp = false,
  args = fields,
) {
  // Scheduler jobs have no browser session. Telemetry is best effort.
  const channel = activityChannel().catch(() => null),
    id = randomUUID(),
    start = Date.now();
  if (mcp) mcpDispatchStream.getStore()?.({type:"mcp_dispatch",server:source,tool:title,callId:id});
  const processContext=backendProcess.getStore()??await headers().then(h=>{
    const processId=h.get("x-horizon-process"), caller=h.get("x-horizon-caller");
    return processId && caller ? {id:processId,caller} : undefined;
  }).catch(()=>undefined)??{id,caller:source+" · "+title};
  const runId = (async () => {
    const { inferenceRun } = await import("./salesforce/usageLookup");
    return inferenceRun.getStore() ?? (await headers()).get("x-horizon-run");
  })().catch(()=>null);
  function size(value:unknown) {
    try { const encoded=JSON.stringify(value); return encoded===undefined?undefined:estimateTokens(encoded); }
    catch { return undefined; }
  }
  const requestTokens=mcp?size(args):undefined;
  function publish(status: string, responseTokens?:number) {
    if(mcp && status!=="Running") mcpDispatchStream.getStore()?.({
      type:"mcp_payload_usage",callId:id,server:source,tool:title,requestTokens,responseTokens
    });
    void channel
      .then(async (key) => {
        if (!key) return;
        const raw = JSON.stringify(fields, (k, v) =>
          /authorization|credential|password|secret|access.token|refresh.token|api.key/i.test(
            k,
          )
            ? "[redacted]"
            : v,
        );
        return getRedis()?.publish(
          key,
          JSON.stringify({
            mcp,requestTokens,responseTokens,
            runId:await runId,caller:processContext.caller,processId:processContext.id,
            source,
            title,
            id,
            status,
            latencyMs: Date.now() - start,
            request: raw.slice(0, 8000),
          }),
        );
      })
      .catch(() => {});
  }
  const trail = mcp && source === "platform.sobject-reads" ? crmReadTrail.getStore() : undefined;
  const step = {server:"salesforce_crm" as const, tool:title, callId:id};
  trail?.({...step, type:"tool_use", input:fields});
  function finishStep(error: boolean) {
    trail?.({...step, type:"tool_result", durationMs:Date.now()-start, is_error:error,
      preview:error ? "Salesforce could not complete this read." : "Salesforce returned the query result."});
  }
  publish("Running");
  try {
    const value = await backendProcess.run(processContext,async()=>source === "Background inference" ? (await import("./salesforce/usageLookup")).inferenceRun.run(id, work) : work());
    const failed = value &&
        typeof value === "object" &&
        (("isError" in value && value.isError) ||
          ("ok" in value && value.ok === false));
    if (mcp) trackUsage({id, kind:"dispatch", server:source, tool:title, outcome:failed ? "error" : "ok", durationMs:Date.now()-start});
    finishStep(Boolean(failed));
    publish(failed ? "Error" : "Completed",mcp?size(value):undefined);
    return value;
  } catch (e) {
    if (mcp) trackUsage({id, kind:"dispatch", server:source, tool:title, outcome:"error", durationMs:Date.now()-start});
    finishStep(true);
    publish("Error");
    throw e;
  }
}

// Share one Redis subscription connection per web dyno across browser tabs.
const listeners = new Map<string,Set<(message:string)=>void>>();
let subscription:ReturnType<NonNullable<ReturnType<typeof getRedis>>["duplicate"]>|undefined;
export function subscribeActivity(channel:string,send:(message:string)=>void,onError:()=>void){
  const redis=getRedis();
  if(!redis)return;
  if(!subscription){
    subscription=redis.duplicate({lazyConnect:true});
    subscription.on("message",(key,message)=>{for(const fn of listeners.get(key)??[])fn(message)});
    subscription.on("error",()=>{/* ioredis reconnects and restores subscriptions. */});
  }
  let group=listeners.get(channel);
  if(!group){
    group=new Set();listeners.set(channel,group);
    void subscription.subscribe(channel).catch(onError);
  }
  group.add(send);
  return ()=>{
    const current=listeners.get(channel);current?.delete(send);
    if(current?.size===0){listeners.delete(channel);void subscription?.unsubscribe(channel).catch(()=>{});}
  };
}
