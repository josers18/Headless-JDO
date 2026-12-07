import type { IterationUsage, RunUsage, Step } from "@/components/horizon/ReasoningTrail";

type Meta = {model:string;backend:string;endpoint?:string};
type Status = "Running"|"Completed"|"Cancelled"|"Error"|"Interrupted";
type McpTool = {server:string;tool:string};
export type Run = {sourcePath?:string;dispatches?:Step[];mcpCallIds?:string[];mcpTools?:McpTool[];id:string;number:number;description?:string;lookup?:string;checkedAt?:number;firstReport?:number;lastReport?:number;toolCount?:number;surface:string;started:number;status:Status;cached?:boolean;ended?:number;
  meta?:Meta;usage?:RunUsage;latency?:number;turns?:number;iterations:IterationUsage[];steps:Step[]};
export type Wire = {id:string;runId?:string;caller?:string;processId?:string;at:number;step:Step};
type Totals = {runs:number;tools:number;turns:number;input:number;output:number;reported:number;estimated:boolean};
const emptyTotals = ():Totals => ({runs:0,tools:0,turns:0,input:0,output:0,reported:0,estimated:false});
type Snapshot = {archived:Run[];lastNumber:number;runs:Run[];wire:Wire[];prior:Totals};
const initial = ():Snapshot => ({lastNumber:0,runs:[],wire:[],archived:[],prior:emptyTotals()});
const labels:Record<string,string> = {brief:"Morning brief",ask:"Ask Horizon",priority:"Priority queue",pulse:"Portfolio pulse",
  drafts:"Pre-drafted actions",arc:"Today’s arc",client:"Customer profile",prep:"Call preparation",insights:"Section insights","pulse-strip":"Book overview"};
function label(surface:string) { return labels[surface.split("/")[2]??""] ?? surface; }
export function backendCaller(call?:Wire) {
  const id=call?.caller;
  if(!id || id==="other" || id==="background")return undefined;
  const callers:Record<string,string>={
    "/api/sf/entity-by-names":"CRM name lookup","/api/sf/labels":"CRM record labels",
    "/api/telemetry/usage":"Model usage lookup","portfolio-owner":"Portfolio switcher",
    "portfolio-stage":"Portfolio stages","sf":"CRM lookup"
  };
  const route=id.startsWith("/api/")?id.slice(5):id;
  return callers[id]??callers[route]??labels[route]??id;
}
type Event = {requestTokens?:number;responseTokens?:number;type:string;description?:string;model?:string;backend?:string;endpoint?:string;usage?:RunUsage & {model?:string};durationMs?:number;
  turns?:number;inputTokens?:number;outputTokens?:number;exact?:boolean;iteration?:number;server?:string;tool?:string;name?:string;
  callId?:string;input?:unknown;is_error?:boolean;isError?:boolean;resultTokens?:number;preview?:string};
type Entry = {at:number} & (
  {kind:"turn";detail:{id:string;surface:string;event:Event}} |
  {kind:"visual";detail:{traceId:string;module:string;operation:string;status:string;tool?:string;server?:string;elapsed?:number;args?:unknown;request?:unknown;preview?:string;usage?:Record<string,number>}} |
  {kind:"backend";detail:{id:string;runId?:string;caller?:string;processId?:string;mcp?:boolean;source:string;title:string;status:string;request?:string;requestTokens?:number;responseTokens?:number;latencyMs?:number}}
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
    sum.runs++;sum.tools+=r.mcpCallIds?.length??r.toolCount??r.steps.length;sum.turns+=r.usage?.turns??r.turns??r.iterations.length;
    const u=runUsage(r);
    if(u){sum.reported++;sum.input+=u.inputTokens;sum.output+=u.outputTokens;sum.estimated ||= !u.exact;}
  }
  return sum;
}
type ModelStats = Totals & {model:string;latencyMs:number;timed:number;errors:number;replays:number;pending:number};
export function modelStats(runs:Run[], prior:Totals): ModelStats[] {
  const groups = new Map<string,ModelStats>();
  // Data 360 reports the provider's model ID. Replays retain the Salesforce
  // configured-model ID. Keep versions and provider variants distinct.
  const aliases = new Map<string,string>([
    ["gemini-4-hydrogen","sfdc_ai__DefaultVertexAIGemini4Hydrogen"],
    ["Google Gemini 4 Hydrogen","sfdc_ai__DefaultVertexAIGemini4Hydrogen"],
  ]);
  const observed = new Map<string,Set<string>>();
  for (const run of runs) {
    const configured = run.meta?.model;
    const parts = run.usage?.models;
    if (!configured?.startsWith("sfdc_ai__Default") || parts?.length !== 1) continue;
    const provider = parts[0]!.model;
    const normalize = (name:string) => name.toLowerCase().replace(/[^a-z0-9]/g,"");
    const configuredName = configured.slice("sfdc_ai__Default".length).replace(/^VertexAI(?=Gemini)/,"");
    if (provider === configured || normalize(provider) !== normalize(configuredName)) continue;
    const ids = observed.get(provider) ?? new Set<string>();
    ids.add(configured);
    observed.set(provider,ids);
  }
  for (const [provider,ids] of observed) {
    if(ids.size === 1) aliases.set(provider,[...ids][0]!);
    else aliases.delete(provider);
  }
  function group(model:string) {
    model=aliases.get(model) ?? model;
    const row=groups.get(model) ?? {...emptyTotals(),model,latencyMs:0,timed:0,errors:0,replays:0,pending:0};
    groups.set(model,row);return row;
  }
  if(prior.runs) Object.assign(group("Earlier runs · model unreported"),prior);
  for(const r of runs) {
    const usage=runUsage(r);
    const parts=r.usage?.models;
    const attributed=parts?.length && usage &&
      parts.reduce((n,p)=>n+p.inputTokens+p.outputTokens,0)===usage.inputTokens+usage.outputTokens ? parts : undefined;
    const row=group(attributed?.length===1 ? attributed[0]!.model : r.meta?.model || "Model unreported");
    if(r.cached){row.replays++;continue;}
    const sum=totals([r],emptyTotals());
    row.runs++;row.tools+=sum.tools;row.turns+=sum.turns;row.errors+=Number(r.status==="Error");
    if(!usage)row.pending++;
    const ms=r.latency ?? (r.ended!==undefined ? r.ended-r.started : undefined);
    if(r.status!=="Running" && ms!==undefined){row.latencyMs+=ms;row.timed++;}
    if(attributed) for(const part of attributed) {
      const target=group(part.model);target.input+=part.inputTokens;target.output+=part.outputTokens;target.reported++;
    } else {
      row.input+=sum.input;row.output+=sum.output;row.reported+=sum.reported;row.estimated ||= sum.estimated;
    }
  }
  return [...groups.values()].sort((a,b)=>(b.input+b.output)-(a.input+a.output) || b.runs-a.runs);
}
function compact(r:Run):Run {
  return {...r,dispatches:undefined,description:undefined,toolCount:r.toolCount??r.steps.length,steps:[],turns:r.turns??r.iterations.length,
    usage:runUsage(r),iterations:[]};
}
let wakeLookup:(()=>void)|undefined;
export function refreshModelUsage() {
  wakeLookup?.();
}
function parseRequest(value?: string) {
  if(!value)return;
  try{return safeInput(JSON.parse(value));}catch{return value;}
}
function withMcpTool(run:Run, server:string, tool:string, callId:string):Run {
  const ids = run.mcpCallIds ?? [];
  if (ids.includes(callId)) return run;
  const tools = run.mcpTools ?? [];
  return {...run,mcpCallIds:[...ids,callId],
    mcpTools:tools.some(t=>t.server===server && t.tool===tool) ? tools : [...tools,{server,tool}]};
}

export function runCallLabel(run:Run) {
  if (run.cached) return "0 new tool calls";
  const count = run.mcpCallIds?.length ?? run.toolCount ?? run.steps.length;
  return count.toLocaleString()+" "+(run.mcpCallIds?.length ? "MCP " : "")+(count===1 ? "tool call" : "tool calls");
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
    const row:Wire={id:d.id,processId:d.processId??old?.processId,runId:d.runId??old?.runId,caller:d.caller??old?.caller,at:old?.at??at,step:{requestTokens:d.requestTokens,responseTokens:d.responseTokens,mcp:d.mcp,callId:d.id,server:d.source,tool:d.title,input:parseRequest(d.request),
      observedAt:old?.at??at,status:d.status==="Running"?"running":d.status==="Error"?"error":"ok",durationMs:d.status==="Running"?undefined:d.latencyMs}};
    if (d.runId && d.mcp) {
      const link=(r:Run)=>r.id===d.runId ? withMcpTool(r,d.source,d.title,d.id) : r;
      state={...state,runs:state.runs.map(link),archived:state.archived.map(link)};
    }
    state={...state,wire:[row,...state.wire.filter(w=>w.id!==d.id)].slice(0,200)};
  }else{
    const visual=entry.kind==="visual" ? entry.detail : null;
    const id=entry.kind==="turn"?entry.detail.id:entry.detail.traceId;
    const retained=state.runs.find(r=>r.id===id);
    const previous=retained ?? state.archived.find(r=>r.id===id);
    const surface=entry.kind==="turn"?label(entry.detail.surface):entry.detail.module;
    let r:Run={id,surface,number:state.lastNumber+1,started:at,status:"Running",steps:[],iterations:[],...previous};
    if(entry.kind==="turn" && entry.detail.surface.startsWith("/")) r.sourcePath=entry.detail.surface.split(/[?#]/)[0];
    if (!previous) {
      for (const call of state.wire) if (call.runId===id && call.step.mcp) r=withMcpTool(r,call.step.server,call.step.tool,call.id);
    }
    if(visual){
      r.description=visual.operation;
      const u=visual.usage;
      const input=u?.inputTokens??u?.input_tokens??u?.prompt_tokens,output=u?.outputTokens??u?.output_tokens??u?.completion_tokens;
      if(input!=null&&output!=null)r.usage={inputTokens:input,outputTokens:output,exact:true};
      r.status=visual.status as Status;r.latency=visual.elapsed;
      r.steps=[{observedAt:r.steps[0]?.observedAt??at,callId:id,server:visual.server??"Visual research",tool:visual.tool??visual.operation,input:safeInput(visual.args??visual.request),
        status:r.status==="Running"?"running":r.status==="Completed"?"ok":"error",durationMs:visual.elapsed,preview:visual.preview?.slice(0,3200)}];
    }else if(entry.kind==="turn"){
      const e=entry.detail.event;
      if(e.model||e.backend)r.meta={backend:e.backend??r.meta?.backend??"",model:e.model??r.meta?.model??"",endpoint:e.endpoint??r.meta?.endpoint};
      if(e.type==="start" && e.description)r.description=e.description;
      switch(e.type){
        case "mcp_payload_usage":
          r.dispatches=r.dispatches?.map(step=>step.callId===e.callId
            ? {...step,requestTokens:e.requestTokens,responseTokens:e.responseTokens} : step);
          break;
        case "mcp_dispatch":
          if(e.server && e.tool && e.callId) {
            r=withMcpTool(r,e.server,e.tool,e.callId);
            if(!r.dispatches?.some(step=>step.callId===e.callId))
              r.dispatches=[...(r.dispatches??[]),{mcp:true,callId:e.callId,server:e.server,tool:e.tool,observedAt:at}];
          }
          break;
        case "cached": r.cached=true;break;
        case "usage_meta": if(e.usage){r.usage=e.usage;r.latency=e.usage.durationMs??r.latency;
          if(e.usage.model)r.meta={backend:r.meta?.backend??"",endpoint:r.meta?.endpoint,model:e.usage.model};}break;
        case "run_latency": r.latency=e.durationMs;r.turns=e.turns;break;
        case "iteration_usage": if(e.iteration!=null && e.inputTokens!=null && e.outputTokens!=null){
          r.iterations=[...r.iterations.filter(i=>i.iteration!==e.iteration),{observedAt:at,iteration:e.iteration,inputTokens:e.inputTokens,
            outputTokens:e.outputTokens,exact:e.exact===true,durationMs:e.durationMs,model:e.model}];}break;
        case "tool_use": case "tool_call": case "tool_result":{
          const tool=e.tool??e.name??"Tool",server=e.server??tool.split("__").slice(0,-1).join("__");
          const result=e.type==="tool_result";
          const index=result?r.steps.findIndex(s=>s.status==="running"&&(e.callId?s.callId===e.callId:s.tool===tool&&s.server===server)):-1;
          const step:Step={...(index>=0?r.steps[index]:{observedAt:at,input:safeInput(e.input),iteration:e.iteration??r.iterations.at(-1)?.iteration}),callId:e.callId,tool,server,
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
    let archived=previous && !retained ? state.archived.map(item=>item.id===id?compact(r):item) : state.archived;
    if(runs.length>100){const last=runs.findLastIndex(item=>item.status!=="Running");if(last>=0)archived=[...archived,compact(runs.splice(last,1)[0]!)];}
    state={...state,runs,archived,lastNumber:Math.max(state.lastNumber,r.number)};
  }
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;for(const fn of listeners)fn();});
}
function save() {
  let snapshot=state;
  while(true){
    try{sessionStorage.setItem(storageKey,JSON.stringify({scope,state:snapshot}));return;}
    catch{
      // Keep the newest details and carry older runs into the session totals.
      if(!snapshot.runs.length && !snapshot.wire.length){
        if(!snapshot.archived.length)return;
        const drop=Math.ceil(snapshot.archived.length/2);
        snapshot={...snapshot,prior:totals(snapshot.archived.slice(0,drop),snapshot.prior),archived:snapshot.archived.slice(drop)};
        continue;
      }
      const keep=Math.floor(snapshot.runs.length/2);
      snapshot={...snapshot,archived:[...snapshot.archived,...snapshot.runs.slice(keep).map(compact)],lastNumber:snapshot.lastNumber,runs:snapshot.runs.slice(0,keep),wire:snapshot.wire.slice(0,Math.floor(snapshot.wire.length/2)),
        prior:snapshot.prior};
    }
  }
}
// Usage audit rows arrive after the answer. Replace the run's estimate only once
// all of its provider calls have matching rows in this runtime session.
const day = 24*60*60_000;
function needsAudit(r:Run) {
  return !r.cached && r.status!=="Running" && r.meta?.model!=="Salesforce CRM" &&
    ["models","coworker"].includes(r.meta?.backend??"") && (!runUsage(r)?.exact || !!r.firstReport);
}
function retryDelay(r:Run, now:number) {
  if(r.firstReport) return 60_000;
  const age=now-(r.ended??r.started);
  return age<60_000 ? 5_000 : age<10*60_000 ? 15_000 : age<60*60_000 ? 60_000 : 5*60_000;
}
async function reconcileUsage(signal:AbortSignal,force:boolean) {
  const activeScope=scope,now=Date.now();
  const due=[...state.runs,...state.archived].filter(r=>needsAudit(r) && now-(r.ended??r.started)<day &&
    (!r.firstReport || now-r.firstReport<10*60_000 || force) && (force || !r.checkedAt || now-r.checkedAt>=retryDelay(r,now)));
  async function check(run:Run) {
    if(signal.aborted || activeScope!==scope)return;
    let lookup="pending", usage:RunUsage|undefined;
    try {
      const response=await fetch("/api/telemetry/usage?run="+encodeURIComponent(run.id),{signal,cache:"no-store"});
      if(!response.ok)throw Error();
      const result=await response.json();usage=result.usage??undefined;
      lookup=usage?"reported":result.status==="unavailable"?"unavailable":"pending";
    } catch { lookup="retry"; }
    if(signal.aborted || activeScope!==scope)return;
    const receivedAt=Date.now();
    const update=(r:Run):Run=>r.id!==run.id?r:{...r,lookup,checkedAt:receivedAt,lastReport:usage?receivedAt:r.lastReport,
      firstReport:usage?(r.firstReport??receivedAt):r.firstReport,usage:usage?{...r.usage,...usage}:r.usage};
    state={...state,runs:state.runs.map(update),archived:state.archived.map(update)};
    for(const notify of listeners)notify();
  }
  // Limit concurrent Data 360 queries when multiple dashboard sections finish together.
  for(let i=0;i<due.length && !signal.aborted;i+=3) await Promise.all(due.slice(i,i+3).map(check));
}
export function startTelemetry(){
  const key=document.documentElement.dataset.telemetryScope;
  if(!key)return;
  if(key!==scope){
    scope=key;state=initial();
    try{const saved=JSON.parse(sessionStorage.getItem(storageKey)??"null");
      if(saved?.scope===scope){
        state=saved.state;state.archived??=[];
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
  let polling=false, again=false;
  const poll=async(force=false)=>{
    if(polling){again ||= force;return;}
    polling=true;
    try{await reconcileUsage(controller.signal,force);}finally{
      polling=false;
      if(again&&!controller.signal.aborted){again=false;void poll(true);}
    }
  };
  wakeLookup=()=>void poll(true);
  const visible=()=>{if(document.visibilityState==="visible")void poll();};
  document.addEventListener("visibilitychange",visible);
  const completed=()=>{if(state.runs.some(r=>needsAudit(r)&&!r.checkedAt))void poll();};
  listeners.add(completed);
  void poll();
  const timer=window.setInterval(()=>void poll(),5000);
  return ()=>{clearInterval(timer);wakeLookup=undefined;listeners.delete(completed);document.removeEventListener("visibilitychange",visible);
    controller.abort();window.removeEventListener("pagehide",save);delete window.horizonTelemetryReceive;};
}
export const telemetrySnapshot=()=>state;
export const subscribeTelemetry=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn);};};
