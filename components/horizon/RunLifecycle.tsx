"use client";

import { CornerDownLeft, GitFork, Monitor, Server, Wrench } from "lucide-react";
import type { Step } from "./ReasoningTrail";
import { ModelName } from "./ModelName";
import { mcpServerName, mcpToolName } from "@/lib/mcp/displayNames";
import { runUsage, type Run } from "@/lib/client/siteTelemetry";
import type { Hop } from "@/lib/client/trajectory";

function UsageMetrics({input,output,calls,turns,estimated=false}:{input?:number;output?:number;calls?:number;turns?:number;estimated?:boolean}) {
  const total=input!=null&&output!=null?input+output:undefined;
  const metrics=[["Total tokens",total,true],["Input tokens",input,true],["Output tokens",output,true],["MCP calls",calls,false],["Turns",turns,false]] as const;
  return <dl className="life-metrics">{metrics.map(([label,value,tokens])=><div key={label} title={value==null?"Unreported":undefined}><dt>{label}</dt>
    <dd>{value==null?"—":(tokens&&estimated?"≈ ":"")+value.toLocaleString()}</dd></div>)}</dl>;
}

function BranchMetrics({steps,partial}:{steps:Step[];partial:boolean}) {
  function sum(key:"requestTokens"|"responseTokens") {
    if(partial || !steps.length || steps.some(step=>step[key]==null))return;
    return steps.reduce((n,step)=>n+step[key]!,0);
  }
  const turns=!partial && steps.length && steps.every(step=>step.iteration!=null)
    ? new Set(steps.map(step=>step.iteration)).size : undefined;
  return <div className="branch-usage"><small>Estimated MCP payload tokens</small>
    <UsageMetrics input={sum("requestTokens")} output={sum("responseTokens")} estimated
      calls={steps.length&&!partial?steps.length:undefined} turns={turns}/></div>;
}

function Connector({count,join=false}:{count:number;join?:boolean}) {
  const centers=Array.from({length:count},(_,i)=>100*(i+.5)/count);
  return <svg aria-hidden="true" className="lifecycle-lines" width="100%" height="32">
    <g transform={join?"translate(0 32) scale(1 -1)":undefined} stroke="currentColor" fill="none">
      <line x1="50%" x2="50%" y1="0" y2="16"/>
      <line x1={centers[0]+"%"} x2={centers[count-1]+"%"} y1="16" y2="16"/>
      {centers.map(x=><line key={x} x1={x+"%"} x2={x+"%"} y1="16" y2="32"/>)}
    </g>
  </svg>;
}

function BranchTool({name,steps,partial}:{name:string;steps:Step[];partial:boolean}) {
  return <div className="life-tool"><strong><Wrench size={14}/>{mcpToolName(name)}</strong>
    {steps.length>0?<details><summary>{steps.length} {partial?"recorded ":""}{steps.length===1?"call":"calls"}</summary>
      <ul>{steps.map((s,i)=><li key={s.callId??i}>{s.status==="ok"?"Completed":s.status==="error"?"Failed":s.status==="running"?"Running":"Dispatched"}
        {s.durationMs!=null && " · "+s.durationMs.toLocaleString()+" ms"}
        {s.resultTokens!=null && " · ≈ "+s.resultTokens.toLocaleString()+" result tokens"}</li>)}</ul></details>:<small>Call details unavailable</small>}
    {steps.length>0&&<small>{[
      steps.some(s=>s.status==="error")?"Failed calls: "+steps.filter(s=>s.status==="error").length:undefined,
      steps.every(s=>s.status==="ok")?"Completed":undefined,
      steps.every(s=>s.durationMs!=null)?steps.reduce((sum,s)=>sum+s.durationMs!,0).toLocaleString()+" ms total":undefined
    ].filter(Boolean).join(" · ")}</small>}
  </div>;
}

export function RunLifecycle({run,hops}:{run:Run;hops:Hop[]}) {
  const branches=new Map<string,Map<string,Step[]>>();
  function tool(server:string,name:string) {
    let tools=branches.get(server);
    if(!tools){tools=new Map();branches.set(server,tools);}
    let calls=tools.get(name);
    if(!calls){calls=[];tools.set(name,calls);}
    return calls;
  }
  for(const entry of run.mcpTools??[]) tool(entry.server,entry.tool);
  let observed=0;
  for(const hop of hops) if(hop.kind==="call" && hop.step.mcp) {
    tool(hop.step.server,hop.step.tool).push(hop.step);
    observed++;
  }
  const usage=runUsage(run);
  const count=run.mcpCallIds?.length??(observed||undefined);
  const turns=run.usage?.turns??run.turns??(run.iterations.length||undefined);
  const ms=run.ended!=null?run.ended-run.started:run.latency;
  return <section className="lifecycle" aria-label="End-to-end run lifecycle">
    <h3><GitFork size={18}/>Run lifecycle</h3>
    <div className="life-node life-source"><Monitor size={20}/><strong>Horizon · {run.surface}</strong>
      <small>{new Date(run.started).toLocaleTimeString()}{run.sourcePath&&" · "+run.sourcePath}</small></div>
    <div className="life-stem"/>
    <div className="life-node life-runtime"><strong>{run.cached?"Original execution":"Execution"}{run.meta?.model&&<> · <ModelName id={run.meta.model}/></>}</strong>
      <UsageMetrics input={usage?.inputTokens} output={usage?.outputTokens} estimated={usage?.exact===false} calls={count} turns={turns}/></div>
    {branches.size>0?<div className="life-scroll" tabIndex={0} aria-label="MCP server branches">
      <div style={{minWidth:branches.size*142}}>
        <Connector count={branches.size}/>
        <div className="life-branches" style={{gridTemplateColumns:"repeat("+branches.size+", minmax(0,1fr))"}}>
          {Array.from(branches,([server,tools])=><div className="life-branch" key={server}>
            <strong className="life-server"><Server size={17}/>{mcpServerName(server)}</strong>
            <BranchMetrics steps={Array.from(tools.values()).flat()} partial={count!=null&&observed<count}/>
            {Array.from(tools,([name,steps])=><BranchTool key={name} name={name} steps={steps} partial={count!=null&&observed<count}/>)}
          </div>)}</div>
        <Connector count={branches.size} join/>
      </div></div>:<div className="life-stem"/>}
    <div className="life-node life-result"><CornerDownLeft size={18}/><strong>{run.cached?"Cached response":run.surface} · {run.status}</strong>
      <small>{[run.cached?"0 new calls · 0 session tokens":undefined,ms!=null?ms.toLocaleString()+" ms elapsed":undefined].filter(Boolean).join(" · ")}</small></div>
  </section>;
}
