"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Activity, Radio, X } from "lucide-react";
import { ProviderIcon } from "./ProviderIcon";
import { TraceDetails, TrailRow } from "./ReasoningTrail";
import { runDescription, runUsage, startTelemetry, subscribeTelemetry, telemetrySnapshot, totals } from "@/lib/client/siteTelemetry";

export function LiveModelTelemetry({open,close}:{open:boolean;close:()=>void}){
  useEffect(startTelemetry,[]);
  const ref=useRef<HTMLElement>(null);
  const closer=useRef<HTMLButtonElement>(null);
  const [view,setView]=useState<"runs"|"wire">("runs");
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
    <div className="site-telemetry-head"><div><small><Radio size={14}/> Live · This session</small><h2>Model telemetry</h2></div>
      <button ref={closer} aria-label="Close telemetry" className="drawer-x" onClick={close}><X size={24}/></button></div>
    <nav aria-label="Telemetry views">{(["runs","wire"] as const).map(key=><button key={key} aria-pressed={view===key}
      onClick={()=>setView(key)}>{key==="runs"?"Runs":"Backend calls"}</button>)}</nav>
    <TelemetryBody view={view}/>
  </aside>;
}

function TelemetryBody({view}:{view:"runs"|"wire"}){
  const {runs,wire,prior}=useSyncExternalStore(subscribeTelemetry,telemetrySnapshot,telemetrySnapshot);
  const sum=totals(runs,prior), running=runs.filter(r=>r.status==="Running").length;
  const replays=runs.filter(r=>r.cached).length;
  const replayOnly=!sum.runs && replays>0;
  const token=(n:number)=>sum.reported||replayOnly?(sum.estimated?"≈ ":"")+n.toLocaleString():"—";
  const metrics=[["Live runs",sum.runs],["Model / agent turns",sum.turns],["Tool calls",sum.tools],
    ["Input tokens",token(sum.input)],["Output tokens",token(sum.output)],["Session tokens",token(sum.input+sum.output)]];
  return <div className="telemetry-scroll">
    <dl className="obs-trace-stats">{metrics.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {view==="wire"?<>
      <h3>Backend calls</h3><p className="sub">Server requests as they arrive. A request can also appear under its originating run.</p>
      {wire.map(w=><div key={w.id}><small>{new Date(w.at).toLocaleTimeString()}</small><TrailRow step={w.step}/></div>)}
      {!wire.length&&<p>Waiting for a backend call.</p>}
    </>:<>
      <h3>Execution history <small>{running} running · {replays} cache {replays===1?"replay":"replays"}</small></h3>
      <p className="sub">Each row shows tokens used in this session. Expand a cache replay to inspect the original run.</p>
      {prior.runs>0 && <p className="sub">Session totals include {prior.runs} earlier live {prior.runs===1?"run":"runs"} outside the displayed history.</p>}
      {runs.map(r=>{
        const usage=runUsage(r);
        const crmOnly = r.meta?.model === "Salesforce CRM";
        const awaiting = ["models","coworker"].includes(r.meta?.backend ?? "") && !usage?.exact && !crmOnly && !r.cached;
        const amount=crmOnly ? "0 model tokens" : r.cached ? "0 session tokens" : usage ? (usage.exact?"":"≈ ")+(usage.inputTokens+usage.outputTokens).toLocaleString()+" tokens" : awaiting ? "Usage pending" : "Tokens unreported";
        return <details className="telemetry-run" key={r.id}><summary>
        {r.meta?.model?<ProviderIcon model={r.meta.backend==="coworker"?"Salesforce":r.meta.model} size={20}/>:<Activity size={18}/>}
        <span className="run-identity"><strong>#{r.number} · {r.surface}</strong><small>{new Date(r.started).toLocaleTimeString()} · {r.meta?.model||(r.status==="Running"?"In progress":"Model unreported")}</small></span>
        <span className="run-outcome"><small>{r.cached?"Cache replay · ":""}{r.status}</small><b>{amount}</b></span>
        <span className="run-description">{runDescription(r)}{awaiting && <small>{r.lookup === "expired" || r.lookup === "unavailable" ? " · Salesforce usage unavailable" : r.lookup === "retry" ? " · Retrying Data 360" : " · Awaiting Data 360 usage"}</small>}{r.lookup === "reported" && <small> · Reported by Data 360</small>}</span></summary>
        <TraceDetails steps={r.steps} usage={r.usage} iterationUsage={r.iterations} inferenceMeta={r.meta} durationMs={r.latency} turns={r.turns}
          note={r.cached?"Original run telemetry. Replaying this result used 0 session tokens.":r.ended?"Observed in browser · "+((r.ended-r.started)/1000).toFixed(2)+" s":undefined}/>
      </details>;})}
      {!runs.length&&<p>Waiting for the first run.</p>}
    </>}
  </div>;
}
