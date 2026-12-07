import type { Run, Wire } from "./siteTelemetry";
import type { IterationUsage, Step } from "@/components/horizon/ReasoningTrail";

export type Hop =
  | {kind:"model"; key:string; at?:number; turn:IterationUsage}
  | {kind:"call"; key:string; at?:number; step:Step};

// The tool stream and backend feed can both observe a physical dispatch.
// Only a shared call ID establishes identity across those sources.
export function trajectoryHops(run:Run, wire:Wire[]): Hop[] {
  const calls = new Map<string,Step>();
  function add(key:string, step:Step) {
    const previous = calls.get(key);
    if (!previous) { calls.set(key,step); return; }
    const physical = step.mcp ? step : previous;
    calls.set(key,{...previous,...step,server:physical.server,tool:physical.tool,
      mcp:previous.mcp || step.mcp, status:step.status==="running" && previous.status && previous.status!=="running" ? previous.status : step.status??previous.status,
      requestTokens:step.requestTokens??previous.requestTokens, responseTokens:step.responseTokens??previous.responseTokens,
      input:step.input??previous.input, durationMs:step.durationMs??previous.durationMs,
      observedAt:Math.min(previous.observedAt??Infinity,step.observedAt??Infinity),
    });
  }
  run.steps.forEach((step,i)=>add(step.callId??"logical-"+i,step));
  run.dispatches?.forEach(step=>add(step.callId!,step));
  for (const call of wire) {
    if(call.runId===run.id || run.mcpCallIds?.includes(call.id)) add(call.id,{...call.step,observedAt:call.at});
  }
  const hops:Hop[]=run.iterations.map(turn=>({kind:"model",key:"turn-"+turn.iteration,at:turn.observedAt,turn}));
  for(const [key,step] of calls) hops.push({kind:"call",key:"call-"+key,at:Number.isFinite(step.observedAt)?step.observedAt:undefined,step});
  return hops.sort((a,b)=>(a.at??Infinity)-(b.at??Infinity));
}

// Navigation retains agent ownership first. Independent backend work is grouped
// by invocation, never by route name or proximity in time.
export function backendProcesses(runs:Run[],wire:Wire[]) {
  const owners=new Set(runs.flatMap(run=>[run.id,...(run.mcpCallIds??[])]));
  const groups=new Map<string,Wire[]>();
  for(const call of wire) {
    if(owners.has(call.id)||call.runId&&owners.has(call.runId))continue;
    const key=call.runId?"run-process-"+call.runId:call.processId?"process-"+call.processId:"wire-"+call.id;
    const group=groups.get(key);
    if(group)group.push(call);else groups.set(key,[call]);
  }
  return Array.from(groups,([id,calls])=>({id,calls:calls.sort((a,b)=>a.at-b.at)}));
}
