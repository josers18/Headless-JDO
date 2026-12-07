"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { Bot, CornerDownLeft, Monitor, Route, Server, Wrench, X } from "lucide-react";
import { backendCaller, runCallLabel, runDescription, runUsage, subscribeTelemetry, telemetrySnapshot, type Run, type Wire } from "@/lib/client/siteTelemetry";
import { backendProcesses, trajectoryHops } from "@/lib/client/trajectory";
import { mcpServerName, mcpToolName } from "@/lib/mcp/displayNames";
import { RunLifecycle } from "./RunLifecycle";
import { AgentFlow } from "./AgentFlow";
import { SessionDiagram } from "./SessionDiagram";
import { ModelName } from "./ModelName";
import { actionType, TrailRow, type Step } from "./ReasoningTrail";

const time=(at:number)=>new Date(at).toLocaleTimeString();
const duration=(ms?:number)=>ms==null?undefined:ms<1000?ms+" ms":(ms/1000).toFixed(2)+" s";
const metric=(...parts:(string|undefined)[])=>parts.filter(Boolean).join(" · ");

function operationPurpose(step:Step) {
  const operation=actionType(step).label;
  const descriptions:Record<string,string> = {
    Query:"Retrieves records matching the query.", Discovery:"Looks up available resources or metadata.",
    Search:"Finds resources matching the search terms.", Analytics:"Requests analytical data.",
    Inference:"Sends a request to the inference provider.", "Agent request":"Delegates work to an agent."
  };
  if (step.tool==="dispatch_readonly") return "Runs a read-only Salesforce operation.";
  return descriptions[operation];
}

function Stage({kind,icon,label,children}:{kind:string;icon:ReactNode;label:string;children:ReactNode}) {
  return <li className={"trajectory-stage trajectory-"+kind}><span className="trajectory-mark" aria-hidden>{icon}</span>
    <div className="trajectory-card"><small>{label}</small>{children}</div></li>;
}

function RunMap({run,wire,archived}:{run:Run;wire:Wire[];archived:boolean}) {
  const hops=trajectoryHops(run,wire), usage=runUsage(run);
  const total=run.cached?"0 session tokens":usage?(usage.exact?"":"≈ ")+(usage.inputTokens+usage.outputTokens).toLocaleString()+" tokens":undefined;
  return <article className="trajectory-map"><h2>#{run.number} · {run.surface}</h2>
    <p>{metric(time(run.started),run.meta?.backend,runCallLabel(run),total)}</p>
    <RunLifecycle run={run} hops={hops}/>
    <details><summary>Sequence diagram</summary><AgentFlow run={run} wire={wire}/></details>
    <h3>Execution details</h3><ol><Stage kind="source" label="Request source" icon={<Monitor/>}><strong>{run.surface}</strong><p>{runDescription(run)}</p>{run.sourcePath&&<code>{run.sourcePath}</code>}</Stage>
      {run.cached && <Stage kind="source" label="Cache replay" icon={<CornerDownLeft/>}><p>Returned a saved response. Any model and tool details below describe the original execution.</p></Stage>}
      {!run.iterations.length && run.meta?.model && run.meta.model!=="Salesforce CRM" &&
        <Stage kind="model" label="Run-level inference" icon={<Bot/>}><strong><ModelName id={run.meta.model}/></strong><p>{metric(run.meta.backend,run.turns!=null?run.turns+" reported turns":undefined)}</p></Stage>}
      {hops.map(h=>h.kind==="model"?<Stage key={h.key} kind="model" label={"Model turn "+h.turn.iteration} icon={<Bot/>}>
        <strong>{h.turn.model||run.meta?.model?<ModelName id={(h.turn.model||run.meta?.model)!}/>:"Inference"}</strong>
        <p>{metric(h.at?time(h.at):"Time unreported",duration(h.turn.durationMs),(h.turn.exact?"":"≈ ")+h.turn.inputTokens.toLocaleString()+" tokens in · "+h.turn.outputTokens.toLocaleString()+" out")}</p>
      </Stage>:<Stage key={h.key} kind="tool" label={h.step.mcp?"MCP dispatch":h.step.iteration?"Tool request · turn "+h.step.iteration:"Recorded operation"} icon={h.step.mcp?<Server/>:<Wrench/>}>
        <TrailRow step={h.step}/><p>{operationPurpose(h.step)}</p><p>{metric(h.at?time(h.at):"Time unreported",duration(h.step.durationMs))}</p>
      </Stage>)}
      {archived && <li className="trajectory-note">Earlier run · Only retained telemetry is available.</li>}
      <Stage kind="outcome" icon={<CornerDownLeft/>} label="Request outcome"><strong>{run.status}</strong><p>{metric(run.ended?time(run.ended):undefined,duration(run.cached && run.ended?run.ended-run.started:run.latency),total)}</p></Stage>
    </ol></article>;
}

export function CallTrajectory({initial,onSelect}:{initial?:string;onSelect?:(id:string)=>void}) {
  const {runs,archived,wire}=useSyncExternalStore(subscribeTelemetry,telemetrySnapshot,telemetrySnapshot);
  const [pick,setPick]=useState(initial);
  const lastRun=useRef<string>();
  const [view,setView]=useState<"diagram"|"details">("details");
  const all=[...runs,...archived].sort((a,b)=>b.number-a.number);
  const entries=[
    ...all.map(run=>({id:"run-"+run.id,label:"#"+run.number+" · "+run.surface,at:run.started,status:run.status,run,call:undefined,calls:undefined})),
    ...backendProcesses(all,wire).map(({id,calls})=>{
      const call=calls[0]!;
      const label=backendCaller(call)??(mcpServerName(call.step.server)+" · "+mcpToolName(call.step.tool));
      const status=calls.some(w=>w.step.status==="running")?"Running":calls.some(w=>w.step.status==="error")?"Error":"Completed";
      return {id,label:label+" · "+calls.length+(calls.length===1?" call":" calls"),at:call.at,status,call,calls,run:undefined};
    })
  ].sort((a,b)=>Number(!!b.run)-Number(!!a.run) ||
    Number(!!backendCaller(b.call))-Number(!!backendCaller(a.call)) || b.at-a.at);
  const selected=entries.find(e=>e.id===pick||e.calls?.some(w=>"wire-"+w.id===pick))??entries.find(e=>e.run)??entries[0];
  const selectedRunId=selected?.run ? selected.id : undefined;
  useEffect(()=>{
    if(selectedRunId) {
      lastRun.current=selectedRunId;
      if(!pick)setPick(selectedRunId);
    }
  },[pick,selectedRunId]);
  const returnRun=all.find(r=>"run-"+r.id===lastRun.current)??all[0];
  const canvas=useRef<HTMLDivElement>(null);
  function showLifecycle() {
    if(!returnRun)return;
    openEvent(selectedRunId??"run-"+returnRun.id);
    requestAnimationFrame(()=>{
      const panel=canvas.current;
      if(panel){panel.scrollTop=0;panel.focus({preventScroll:true});panel.scrollIntoView({block:"nearest"});}
    });
  }
  function openEvent(id:string) {
    if(id.startsWith("run-"))lastRun.current=id;
    setPick(id);
    onSelect?.(id);
    setView("details");
  }
  return <div className="trajectory-workspace">
    <div className="trajectory-heading"><Route aria-hidden/><h1>Call trajectories</h1>
      <div className="trajectory-view-switch" role="group" aria-label="Telemetry presentation">
        <button type="button" disabled={!returnRun} aria-pressed={view==="details" && !!selectedRunId} onClick={showLifecycle}>Run lifecycle</button>
        <button type="button" aria-pressed={view==="diagram"} onClick={()=>setView("diagram")}>Session diagram</button>

      </div></div>
    {!selected?<p>Session calls appear here as Horizon receives telemetry.</p>:view==="diagram"?<SessionDiagram events={entries} open={openEvent}/>:<div className="trajectory-columns">
      <nav className="trajectory-index" aria-label="Session calls"><h2>Session calls</h2>{entries.map(e=><button type="button" key={e.id} aria-current={selected.id===e.id?"true":undefined} onClick={()=>openEvent(e.id)}>
        <strong>{e.label}</strong><small>{time(e.at)} · {e.status}{e.call&&backendCaller(e.call)&&" · "+backendCaller(e.call)}</small></button>)}</nav>
      <div className="trajectory-canvas" ref={canvas} tabIndex={-1} key={selected.id}>{selected.run?<RunMap run={selected.run} wire={wire} archived={archived.some(r=>r.id===selected.run.id)}/>:selected.call&&
        <article className="trajectory-map"><h2>{backendCaller(selected.call)??"Backend request"}</h2>{returnRun&&<button type="button" className="trajectory-trigger" onClick={showLifecycle}><CornerDownLeft size={15}/>Return to #{returnRun.number} · {returnRun.surface}</button>}<p>{time(selected.at)} · {selected.call.caller??"Source unavailable"}</p>
          {(selected.call.runId||selected.call.processId)&&<p>Process ID <code>{selected.call.processId??selected.call.runId}</code></p>}
          <ol>{selected.calls.map(w=><Stage key={w.id} kind="tool" icon={<Server/>} label={w.step.mcp?"MCP dispatch":"Backend operation"}>
            <TrailRow step={w.step}/><p>{metric(time(w.at),duration(w.step.durationMs),operationPurpose(w.step))}</p>
          </Stage>)}</ol>{selected.calls.length===1&&<AgentFlow call={selected.call} wire={wire}/>}</article>}
      </div></div>}
  </div>;
}

export function TrajectoryDialog({initial,close}:{initial:string;close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [selected,setSelected]=useState(initial);
  useEffect(()=>{const dialog=ref.current!;dialog.showModal();return ()=>dialog.close();},[]);
  return <dialog ref={ref} className="trajectory-dialog" aria-label="Call trajectories" onCancel={close}>
    <div className="trajectory-actions"><Link href={{pathname:"/telemetry",query:{call:selected}}} onClick={close}>Open full screen</Link>
      <button type="button" aria-label="Close call trajectories" onClick={close}><X/></button></div>
    <CallTrajectory initial={initial} onSelect={setSelected}/></dialog>;
}
