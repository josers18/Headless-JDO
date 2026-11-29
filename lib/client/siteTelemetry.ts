import type { IterationUsage, RunUsage, Step } from "@/components/horizon/ReasoningTrail";

type Meta = {model:string;backend:string;endpoint?:string};
type Status = "Running"|"Completed"|"Cancelled"|"Error"|"Interrupted";
export type Run = {id:string;number:number;description?:string;lookup?:string;surface:string;started:number;status:Status;cached?:boolean;ended?:number;
  meta?:Meta;usage?:RunUsage;latency?:number;turns?:number;iterations:IterationUsage[];steps:Step[]};
type Wire = {id:string;at:number;step:Step};
type Totals = {runs:number;tools:number;turns:number;input:number;output:number;reported:number;estimated:boolean};
const emptyTotals = ():Totals => ({runs:0,tools:0,turns:0,input:0,output:0,reported:0,estimated:false});
type Snapshot = {lastNumber:number;runs:Run[];wire:Wire[];prior:Totals};
const initial = ():Snapshot => ({lastNumber:0,runs:[],wire:[],prior:emptyTotals()});
const labels:Record<string,string> = {brief:"Morning brief",ask:"Ask Horizon",priority:"Priority queue",pulse:"Portfolio pulse",
  drafts:"Pre-drafted actions",arc:"Today’s arc",client:"Customer profile",prep:"Call preparation",insights:"Section insights","pulse-strip":"Book overview"};
function label(surface:string) { return labels[surface.split("/")[2]??""] ?? surface; }
type Event = {type:string;description?:string;model?:string;backend?:string;endpoint?:string;usage?:RunUsage & {model?:string};durationMs?:number;
  turns?:number;inputTokens?:number;outputTokens?:number;exact?:boolean;iteration?:number;server?:string;tool?:string;name?:string;
  callId?:string;input?:unknown;is_error?:boolean;isError?:boolean;resultTokens?:number;preview?:string};
type Entry = {at:number} & (
  {kind:"turn";detail:{id:string;surface:string;event:Event}} |
  {kind:"visual";detail:{traceId:string;module:string;operation:string;status:string;tool?:string;server?:string;elapsed?:number;args?:unknown;request?:unknown;preview?:string;usage?:Record<string,number>}} |
  {kind:"backend";detail:{id:string;source:string;title:string;status:string;request?:string;latencyMs?:number}}
);
declare global { interface Window {horizonTelemetryQueue?:Entry[];horizonTelemetryReceive?:(e:Entry)=>void} }
let state = initial(), scope = "", frame = 0;
const listeners = new Set<()=>void>();
const storageKey = "hz-live-telemetry-v1";
function safeInput(input:unknown) {
  if(input == null)return;
  const json = JSON.stringify(input,(k,v)=>/authorization|credential|password|secret|access.token|refresh.token|api.key/i.test(k)?"[redacted]":v);
  return json.length>6000 ? json.slice(0,6000)+"…" : JSON.parse(json);
}
const purposes:Record<string,string>={
  "Morning brief":"Identify the most important follow-up for today.",
  "Portfolio pulse":"Review pipeline stages and highlight deals needing attention.",
  "Priority queue":"Rank upcoming and overdue client follow-ups.",
  "Today’s arc":"Prepare the day’s meetings and follow-up schedule.",
  "Pre-drafted actions":"Draft outreach and tasks for review.",
  "Customer profile":"Gather relationship details and recent activity.",
  "Section insights":"Summarize changes across the banker’s dashboard.",
  "Book overview":"Summarize open tasks and upcoming meetings.",
  "Call preparation":"Prepare talking points for a client call.",
  "Thread title":"Name the conversation from its opening question.",
  "Follow-up suggestions":"Suggest questions based on the current conversation.",
  "Chart selection":"Choose a chart for the analysis results.",
  "Chart data extraction":"Extract chart values from the analysis.",
};
export function runDescription(r:Run){
  if(r.description)return r.description;
  if(purposes[r.surface])return purposes[r.surface];
  const first=r.steps[0];
  if(first)return [first.server,first.tool].filter(Boolean).join(" · ");
  return "Request details unavailable.";
}
export function runUsage(r:Run) {
  if(r.meta?.model==="Salesforce CRM")return {inputTokens:0,outputTokens:0,exact:true,turns:0};
  if(r.usage)return r.usage;
  if(!r.iterations.length)return;
  return r.iterations.reduce((a,u)=>({inputTokens:a.inputTokens+u.inputTokens,outputTokens:a.outputTokens+u.outputTokens,exact:a.exact&&u.exact}),{inputTokens:0,outputTokens:0,exact:true});
}
export function totals(runs:Run[], prior:Totals) {
  const sum={...prior};
  for(const r of runs){
    if(r.cached)continue;
    sum.runs++;sum.tools+=r.steps.length;sum.turns+=r.usage?.turns??r.turns??r.iterations.length;
    const u=runUsage(r);
    if(u){sum.reported++;sum.input+=u.inputTokens;sum.output+=u.outputTokens;sum.estimated ||= !u.exact;}
  }
  return sum;
}
function parseRequest(value?: string) {
  if(!value)return;
  try{return safeInput(JSON.parse(value));}catch{return value;}
}
function receive(entry:Entry) {
  const {at}=entry;
  if(entry.kind==="backend"){
    const d=entry.detail;
    if(d.source==="Background inference") {
      try {
        const meta=JSON.parse(d.request??"{}"),base={surface:d.title,id:d.id};
        const emit=(event:Event)=>receive({at,kind:"turn",detail:{...base,event}});
        emit({type:"inference_meta",model:meta.model,backend:meta.backend,endpoint:meta.endpoint});
        if(d.status!=="Running"){
          if(meta.usage)emit({type:"usage_meta",usage:meta.usage});
          emit({type:"run_latency",durationMs:d.latencyMs,turns:1});
          emit({type:d.status==="Error"?"error":"done"});
        }
      }catch{/* The wire entry is still available. */}
    }
    const old=state.wire.find(w=>w.id===d.id);
    if(old && old.step.status!=="running" && d.status==="Running")return;
    const row:Wire={id:d.id,at:old?.at??at,step:{callId:d.id,server:d.source,tool:d.title,input:parseRequest(d.request),
      status:d.status==="Running"?"running":d.status==="Error"?"error":"ok",durationMs:d.status==="Running"?undefined:d.latencyMs}};
    state={...state,wire:[row,...state.wire.filter(w=>w.id!==d.id)].slice(0,200)};
  }else{
    const visual=entry.kind==="visual" ? entry.detail : null;
    const id=entry.kind==="turn"?entry.detail.id:entry.detail.traceId;
    const previous=state.runs.find(r=>r.id===id);
    const surface=entry.kind==="turn"?label(entry.detail.surface):entry.detail.module;
    const r:Run={id,surface,number:state.lastNumber+1,started:at,status:"Running",steps:[],iterations:[],...previous};
    if(visual){
      r.description=visual.operation;
      const u=visual.usage;
      const input=u?.inputTokens??u?.input_tokens??u?.prompt_tokens,output=u?.outputTokens??u?.output_tokens??u?.completion_tokens;
      if(input!=null&&output!=null)r.usage={inputTokens:input,outputTokens:output,exact:true};
      r.status=visual.status as Status;r.latency=visual.elapsed;
      r.steps=[{callId:id,server:visual.server??"Visual research",tool:visual.tool??visual.operation,input:safeInput(visual.args??visual.request),
        status:r.status==="Running"?"running":r.status==="Completed"?"ok":"error",durationMs:visual.elapsed,preview:visual.preview?.slice(0,3200)}];
    }else if(entry.kind==="turn"){
      const e=entry.detail.event;
      if(e.model||e.backend)r.meta={backend:e.backend??r.meta?.backend??"",model:e.model??r.meta?.model??"",endpoint:e.endpoint??r.meta?.endpoint};
      if(e.type==="start" && e.description)r.description=e.description;
      switch(e.type){
        case "cached": r.cached=true;break;
        case "usage_meta": if(e.usage){r.usage=e.usage;r.latency=e.usage.durationMs??r.latency;
          if(e.usage.model)r.meta={backend:r.meta?.backend??"",endpoint:r.meta?.endpoint,model:e.usage.model};}break;
        case "run_latency": r.latency=e.durationMs;r.turns=e.turns;break;
        case "iteration_usage": if(e.iteration!=null && e.inputTokens!=null && e.outputTokens!=null){
          r.iterations=[...r.iterations.filter(i=>i.iteration!==e.iteration),{iteration:e.iteration,inputTokens:e.inputTokens,
            outputTokens:e.outputTokens,exact:e.exact===true,durationMs:e.durationMs,model:e.model}];}break;
        case "tool_use": case "tool_call": case "tool_result":{
          const tool=e.tool??e.name??"Tool",server=e.server??tool.split("__").slice(0,-1).join("__");
          const result=e.type==="tool_result";
          const index=result?r.steps.findIndex(s=>s.status==="running"&&(e.callId?s.callId===e.callId:s.tool===tool&&s.server===server)):-1;
          const step:Step={...(index>=0?r.steps[index]:{input:safeInput(e.input),iteration:r.iterations.at(-1)?.iteration}),callId:e.callId,tool,server,
            status:result?(e.isError||e.is_error?"error":"ok"):"running",preview:e.preview?.slice(0,3200),durationMs:e.durationMs,resultTokens:e.resultTokens};
          r.steps=index<0?[...r.steps,step]:r.steps.map((s,i)=>i===index?step:s);break;
        }
        case "done": if(r.status==="Running")r.status="Completed";break;
        case "cancelled": if(r.status==="Running")r.status="Cancelled";break;
        case "error":r.status="Error";break;
      }
    }
    if(r.status!=="Running")r.ended??=at;
    const runs=previous?state.runs.map(item=>item.id===id?r:item):[r,...state.runs];
    let prior=state.prior;
    if(runs.length>100){const last=runs.findLastIndex(item=>item.status!=="Running");if(last>=0)prior=totals(runs.splice(last,1),prior);}
    state={...state,runs,prior,lastNumber:Math.max(state.lastNumber,r.number)};
  }
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;for(const fn of listeners)fn();});
}
function save() {
  let snapshot=state;
  while(true){
    try{sessionStorage.setItem(storageKey,JSON.stringify({scope,state:snapshot}));return;}
    catch{
      // Keep the newest details and carry older runs into the session totals.
      if(!snapshot.runs.length && !snapshot.wire.length)return;
      const keep=Math.floor(snapshot.runs.length/2);
      snapshot={lastNumber:snapshot.lastNumber,runs:snapshot.runs.slice(0,keep),wire:snapshot.wire.slice(0,Math.floor(snapshot.wire.length/2)),
        prior:totals(snapshot.runs.slice(keep),snapshot.prior)};
    }
  }
}
// Usage audit rows arrive after the answer. Replace the run's estimate only once
// all of its provider calls have matching rows in this runtime session.
async function reconcileUsage(signal: AbortSignal) {
  const activeScope = scope;
  for (const run of state.runs) {
    if (signal.aborted || activeScope !== scope) return;
    if (run.cached || run.status === "Running" || runUsage(run)?.exact || run.meta?.model === "Salesforce CRM" ||
        !["coworker","models"].includes(run.meta?.backend ?? "") || ["unavailable","expired"].includes(run.lookup ?? "")) continue;
    let lookup = "pending", usage: RunUsage | undefined;
    if (Date.now() - (run.ended ?? run.started) > 60 * 60_000) lookup = "expired";
    else {
      try {
        const response = await fetch("/api/telemetry/usage?run=" + encodeURIComponent(run.id), {signal, cache:"no-store"});
        if (!response.ok) throw Error();
        const result = await response.json();
        lookup = result.status;
        usage = result.usage;
      } catch { lookup = "retry"; }
    }
    if (signal.aborted || activeScope !== scope) return;
    state = {...state, runs:state.runs.map(r => r.id === run.id ? {...r,lookup,
      usage:usage ? {...r.usage,...usage} : r.usage} : r)};
    for (const notify of listeners) notify();
  }
}

export function startTelemetry(){
  const key=document.documentElement.dataset.telemetryScope;
  if(!key)return;
  if(key!==scope){
    scope=key;state=initial();
    try{const saved=JSON.parse(sessionStorage.getItem(storageKey)??"null");
      if(saved?.scope===scope){
        state=saved.state;
        state.lastNumber??=state.prior.runs+state.runs.length;
        state.runs=state.runs.map((r,index)=>({...r,number:r.number??state.lastNumber-index,
          status:r.status==="Running"?"Interrupted":r.status}));
      }
      else sessionStorage.removeItem(storageKey);
    }catch{/* Start a fresh session. */}
  }
  window.horizonTelemetryReceive=receive;
  for(const e of window.horizonTelemetryQueue?.splice(0)??[])receive(e);
  window.addEventListener("pagehide",save);
  const controller = new AbortController();
  let polling = false;
  const poll = async () => { if (polling) return; polling = true; try { await reconcileUsage(controller.signal); } finally { polling = false; } };
  const first = window.setTimeout(poll, 4000);
  const timer = window.setInterval(poll, 30000);
  return ()=>{clearTimeout(first);clearInterval(timer);controller.abort();window.removeEventListener("pagehide",save);delete window.horizonTelemetryReceive;};
}
export const telemetrySnapshot=()=>state;
export const subscribeTelemetry=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn);};};
