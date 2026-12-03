import { AsyncLocalStorage } from "node:async_hooks";
import { cookies, headers } from "next/headers";
import { telemetryRunScope } from "@/lib/telemetryRuntime";
import { createHash, randomUUID } from "node:crypto";
import { getRedis } from "./redis";
import { getSessionId, getTokenCookie } from "./salesforce/token";

export type McpDispatch = {type:"mcp_dispatch";server:string;tool:string;callId:string};
export const mcpDispatchStream = new AsyncLocalStorage<(event:McpDispatch)=>void>();

export function observeMcpTool<T>(server:string, tool:string, fields:Record<string,unknown>, work:()=>Promise<T>) {
  return observeBackend(server,tool,fields,work,true);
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
) {
  // Scheduler jobs have no browser session. Telemetry is best effort.
  const channel = activityChannel().catch(() => null),
    id = randomUUID(),
    start = Date.now();
  if (mcp) mcpDispatchStream.getStore()?.({type:"mcp_dispatch",server:source,tool:title,callId:id});
  const runId = mcp ? (async () => {
    const { inferenceRun } = await import("./salesforce/usageLookup");
    return inferenceRun.getStore() ?? (await headers()).get("x-horizon-run");
  })().catch(()=>null) : undefined;
  function publish(status: string) {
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
            mcp,
            runId:await runId,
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
  publish("Running");
  try {
    const value = source === "Background inference" ? await (await import("./salesforce/usageLookup")).inferenceRun.run(id, work) : await work();
    publish(
      value &&
        typeof value === "object" &&
        (("isError" in value && value.isError) ||
          ("ok" in value && value.ok === false))
        ? "Error"
        : "Completed",
    );
    return value;
  } catch (e) {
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
