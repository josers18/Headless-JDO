"use client";
import { TelemetryCallLabels } from "./TelemetryCallLabels";
import {ModelName,ModelNames} from "./ModelName";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { TrajectoryDialog } from "./CallTrajectory";
import { AgentLog } from "./AgentLog";
import { TokenSpendPanel } from "./TokenSpendPanel";
import { Activity, ChevronRight, Route, Radio, X } from "lucide-react";
import { ProviderIcon, runModelNames } from "./ProviderIcon";
import { TraceDetails, TrailRow } from "./ReasoningTrail";
import { backendCaller, modelStats, refreshModelUsage, runCallLabel, runDescription, runUsage, startTelemetry, subscribeTelemetry, telemetrySnapshot, totals } from "@/lib/client/siteTelemetry";

export function LiveModelTelemetry({open,close,runtimeLabel}:{open:boolean;close:()=>void;runtimeLabel:string}){
  useEffect(startTelemetry,[]);
  const [trajectory,setTrajectory]=useState<string>();
  const ref=useRef<HTMLElement>(null);
  const closer=useRef<HTMLButtonElement>(null);
  const [view,setView]=useState<"runs"|"models"|"wire"|"activity">("runs");
  useEffect(()=>{
    const panel=ref.current;
    if(!open || !panel)return;
    const trigger=document.activeElement;
    closer.current?.focus({preventScroll:true});
    document.body.classList.add("telemetry-open");
    const esc=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!document.querySelector("dialog:modal"))close();};
    document.addEventListener("keydown",esc);
    return ()=>{document.body.classList.remove("telemetry-open");document.removeEventListener("keydown",esc);
      if(trigger instanceof HTMLElement && trigger.isConnected && panel.contains(document.activeElement))trigger.focus();};
  },[open,close]);
  if(!open)return null;
  return <aside ref={ref} id="site-telemetry" aria-label="Live model telemetry" className="site-telemetry component-trace">
    <div className="site-telemetry-head"><div><small><Radio size={14}/> Live · This session</small><h2>Model telemetry</h2><p className="telemetry-runtime"><span>Active runtime</span><strong>{runtimeLabel}</strong></p></div>
      <button ref={closer} aria-label="Close telemetry" className="drawer-x" onClick={close}><X size={24}/></button></div>
    <Link href={{pathname:"/telemetry"}} className="trajectory-open" onClick={close}><Route size={16}/> Explore run lifecycles</Link>
    <nav aria-label="Telemetry views">{(["runs","models","wire","activity"] as const).map(key=><button key={key} aria-pressed={view===key}
      onClick={()=>setView(key)}>{key==="runs"?"Runs":key==="models"?"Models":key==="activity"?"Activity":"Backend calls"}</button>)}</nav>
    {view==="activity" ? <div className="telemetry-scroll"><h3>Session activity</h3><AgentLog/><TokenSpendPanel/></div> : <TelemetryBody view={view} openTrajectory={setTrajectory}/>}
    {trajectory && <TrajectoryDialog initial={trajectory} close={()=>setTrajectory(undefined)}/>}
  </aside>;
}

function TelemetryBody({view,openTrajectory}:{view:"runs"|"models"|"wire";openTrajectory:(id:string)=>void}){
  const {runs,wire,prior,archived}=useSyncExternalStore(subscribeTelemetry,telemetrySnapshot,telemetrySnapshot);
  const all=[...runs,...archived];
  const salesforceRuns=all.filter(r=>!r.cached && r.meta?.model!=="Salesforce CRM" && ["models","coworker"].includes(r.meta?.backend??""));
  const latestCheck=salesforceRuns.reduce((latest,r)=>Math.max(latest,r.checkedAt??0),0);
  const confirmed=salesforceRuns.filter(r=>r.firstReport);
  const latestReport=confirmed.reduce((latest,r)=>Math.max(latest,r.lastReport??r.firstReport??0),0);
  const outstanding=salesforceRuns.filter(r=>!r.firstReport && r.status!=="Running" && !runUsage(r)?.exact);
  const waiting=outstanding.filter(r=>Date.now()-(r.ended??r.started)<24*60*60_000);
  const direct=salesforceRuns.filter(r=>!r.firstReport && runUsage(r)?.exact).length;
  const time=(ms:number)=>new Date(ms).toLocaleTimeString();
  const sum=totals(all,prior), running=runs.filter(r=>r.status==="Running").length;
  const replays=all.filter(r=>r.cached).length;
  const replayOnly=!sum.runs && replays>0;
  const token=(n:number)=>sum.reported||replayOnly?(sum.estimated?"≈ ":"")+n.toLocaleString():"—";
  const metrics=[["Live runs",sum.runs],["Model / agent turns",sum.turns],["Tool calls",sum.tools],
    ["Input tokens",token(sum.input)],["Output tokens",token(sum.output)],["Session tokens",token(sum.input+sum.output)]];
  return <div className="telemetry-scroll">
    <dl className="obs-trace-stats">{metrics.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {salesforceRuns.length>0 && view!=="wire" && <div className="usage-refresh"><div role="status"><strong>{latestReport?"✓ Data 360 usage retrieved":"No usage retrieved from Data 360 yet"}</strong>
      {latestReport>0 && <small>Last successful retrieval at {time(latestReport)} · {confirmed.length} {confirmed.length===1?"run":"runs"} confirmed</small>}
      {waiting.length>0 && <small>{waiting.length} {waiting.length===1?"run awaiting":"runs awaiting"} Data 360 usage</small>}
      {outstanding.length>waiting.length && <small>Lookup window ended for {outstanding.length-waiting.length} run(s)</small>}
      {direct>0 && <small>Provider reported usage directly for {direct} {direct===1?"run":"runs"}</small>}
      {latestCheck>0 && <small>Last lookup attempt at {time(latestCheck)}</small>}</div>
      <button onClick={refreshModelUsage}>Refresh usage</button></div>}
    {view==="models"?<>
      <h3>Usage by model</h3>
      {modelStats(all,prior).map(m=>{
        const count=(n:number)=>m.reported?(m.estimated?"≈ ":"")+n.toLocaleString():m.replays&&!m.runs?"0":"—";
        return <section key={m.model} className="telemetry-model">
          <header><ProviderIcon model={m.model} size={26}/><strong><ModelName id={m.model}/></strong></header>
          <dl>{[["Total tokens",count(m.input+m.output)],["Input",count(m.input)],["Output",count(m.output)],
            ["Live runs",m.runs],["Turns",m.turns],["Tool calls",m.tools],
            ["Avg. run time",m.timed?(m.latencyMs/m.timed/1000).toFixed(2)+" s":"—"],["Failed runs",m.errors],["Cache replays",m.replays]].map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
          {m.pending>0 && <small>{m.pending} {m.pending===1?"run has":"runs have"} no token count yet.</small>}
        </section>;
      })}
      {!all.length && !prior.runs && <p>Model usage appears when the first run starts.</p>}
    </>:view==="wire"?<>
      <h3>Backend calls</h3><p className="sub">Server requests as they arrive. A request can also appear under its originating run.</p>
      {wire.map(w=>{
        const owner=all.find(r=>r.id===w.runId || r.id===w.id || r.mcpCallIds?.includes(w.id));
        return <div key={w.id}><small>{new Date(w.at).toLocaleTimeString()}{owner ? <> · #{owner.number} {owner.surface}</> : backendCaller(w) && <> · {backendCaller(w)}</>}</small> <button className="trajectory-trigger" title="View call trajectory" aria-label={"View trajectory for "+w.step.tool} onClick={()=>openTrajectory(owner?"run-"+owner.id:"wire-"+w.id)}><Route size={16}/></button><TrailRow step={w.step}/></div>;
      })}
      {!wire.length&&<p>Waiting for a backend call.</p>}
    </>:<>
      <h3>Execution history <small>{running} running · {replays} cache {replays===1?"replay":"replays"}</small></h3>
      <p className="sub">Each row shows tokens used in this session. Expand a cache replay to inspect the original run.</p>
      {(prior.runs+archived.length)>0 && <p className="sub">Session totals include {prior.runs+archived.length} earlier runs outside the displayed history.</p>}
      {runs.map(r=>{
        const usage=runUsage(r);
        const names=runModelNames(r.meta?.model,r.usage?.models,r.iterations);
        const crmOnly = r.meta?.model === "Salesforce CRM";
        const expired=Date.now()-(r.ended??r.started)>=24*60*60_000;
        const awaiting = ["models","coworker"].includes(r.meta?.backend ?? "") && !usage?.exact && !crmOnly && !r.cached;
        const amount=crmOnly ? "0 model tokens" : r.cached ? "0 session tokens" : usage ? (usage.exact?"":"≈ ")+(usage.inputTokens+usage.outputTokens).toLocaleString()+" tokens" : awaiting ? "Usage pending" : "Tokens unreported";
        return <details className="telemetry-run" key={r.id}><summary>
        <span className="run-model-marks">{names.length ? names.map(model=><ProviderIcon key={model} model={model} size={20}/>) : <Activity size={18}/>}</span>
        <span className="run-identity"><strong>#{r.number} · {r.surface}</strong><small>{new Date(r.started).toLocaleTimeString()} · {names.length?<ModelNames ids={names}/>:(r.status==="Running"?"In progress":"Model unreported")}</small></span>
        <span className="run-outcome"><ChevronRight aria-hidden="true" className="run-chevron" size={15}/><small>{r.cached?"Cache replay · ":""}{r.status}</small><b>{amount}</b></span>
        <span className="run-description">{runDescription(r)}{awaiting && <small>{expired ? " · Salesforce usage unavailable" : r.lookup === "retry" ? " · Retrying Data 360" : r.lookup === "unavailable" ? " · Waiting for a Salesforce usage reference" : " · Awaiting Data 360 usage"}</small>}{r.firstReport && <small> · Retrieved from Data 360 at {time(r.firstReport)}</small>}</span>
        <span className="run-call-summary">
          <b>{runCallLabel(r)}</b>
          {r.mcpTools?.length
            ? <span className="run-call-pairs">{r.cached && <span className="original-run-count">Original run{r.mcpCallIds?.length ? " ("+r.mcpCallIds.length+" calls)" : ""}</span>}
                {r.mcpTools.map(t=><TelemetryCallLabels key={t.server+"/"+t.tool} server={t.server} tool={t.tool}/>)}</span>
            : <span>{r.status==="Running"?"Awaiting MCP dispatch":"MCP unreported"}</span>}
          <button type="button" className="trajectory-trigger" aria-label={"View trajectory for run "+r.number} onClick={e=>{e.preventDefault();openTrajectory("run-"+r.id);}}><Route size={15}/> View trajectory</button>
        </span></summary>
        <div className="telemetry-run-details"><TraceDetails steps={r.steps} usage={r.usage} iterationUsage={r.iterations} inferenceMeta={r.meta} durationMs={r.latency} turns={r.turns}
          note={r.cached?"Original run telemetry. Replaying this result used 0 session tokens.":r.ended?"Observed in browser · "+((r.ended-r.started)/1000).toFixed(2)+" s":undefined}/></div>
      </details>;})}
      {!runs.length&&<p>Waiting for the first run.</p>}
    </>}
  </div>;
}
