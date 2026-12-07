"use client";

import { useId, type ReactNode } from "react";
import { ArrowLeftRight, ArrowRight, BrainCircuit, Database, Monitor, Workflow } from "lucide-react";
import { mcpServerName, mcpToolName } from "@/lib/mcp/displayNames";
import { trajectoryHops } from "@/lib/client/trajectory";
import type { Run, Wire } from "@/lib/client/siteTelemetry";
import { ModelName } from "./ModelName";

const actors = {
  source:{name:"Request source",icon:Monitor},
  app:{name:"Horizon",icon:Workflow},
  model:{name:"Model",icon:BrainCircuit},
  tool:{name:"Tools & services",icon:Database},
};
type Actor = keyof typeof actors;
type Exchange = {from:Actor;to:Actor;label:ReactNode;detail?:string;reply?:boolean};

export function AgentFlow({run,wire,call}:{run?:Run;wire:Wire[];call?:Wire}) {
  const marker=useId().replace(/:/g,"");
  const exchanges:Exchange[]=[];
  const add=(from:Actor,to:Actor,label:ReactNode,detail?:string,reply=false)=>exchanges.push({from,to,label,detail,reply});
  function tool(step:Wire["step"]) {
    add("app","tool",mcpToolName(step.tool),mcpServerName(step.server));
    if(step.status==="ok" || step.status==="error")
      add("tool","app",step.status==="ok"?"Tool result":"Tool error",step.durationMs!=null?step.durationMs.toLocaleString()+" ms":undefined,true);
  }
  if(run) {
    add("source","app",run.surface,run.sourcePath);
    if(run.cached) add("app","source","Cache replay","Saved response",true);
    else {
      const hops=trajectoryHops(run,wire);
      if(!run.iterations.length && run.meta?.model && run.meta.model!=="Salesforce CRM")
        add("app","model",<ModelName id={run.meta.model}/>,"Run-level model attribution");
      for(const hop of hops) {
        if(hop.kind==="call") tool(hop.step);
        else {
          const model=hop.turn.model||run.meta?.model;
          add("app","model",model?<ModelName id={model}/>:"Inference","Model turn "+hop.turn.iteration);
          add("model","app","Turn "+hop.turn.iteration+" result",
            (hop.turn.exact?"":"≈ ")+hop.turn.inputTokens.toLocaleString()+" in · "+hop.turn.outputTokens.toLocaleString()+" out",true);
        }
      }
      if(run.status!=="Running") add("app","source",run.status,undefined,true);
    }
  } else if(call) tool(call.step);
  const lanes=(Object.keys(actors) as Actor[]).filter(a=>exchanges.some(e=>e.from===a||e.to===a));
  const position=(a:Actor)=>(lanes.indexOf(a)+.5)*100/lanes.length;
  return <section className="agent-flow" aria-label="Agent interaction diagram">
    <div className="flow-scroll" tabIndex={0} aria-label="Interaction diagram, scroll horizontally if needed">
      <div className="flow-board" style={{minWidth:lanes.length*143}}>
        <div className="flow-lanes" style={{gridTemplateColumns:"repeat("+lanes.length+",1fr)"}}>{lanes.map(a=>{
          const Icon=actors[a].icon;
          return <div key={a} className={"flow-actor actor-"+a}><Icon aria-hidden size={21}/><strong>{actors[a].name}</strong></div>;
        })}</div>
        <div className="flow-body">
          {lanes.map(a=><span key={a} className="flow-lifeline" aria-hidden style={{left:position(a)+"%"}}/>)}
          <ol>{exchanges.map((e,i)=>{
            const x1=position(e.from),x2=position(e.to);
            return <li key={i} className={"flow-exchange actor-"+(e.reply?e.from:e.to)}>
              <span className="sr-only">{actors[e.from].name} to {actors[e.to].name}. </span>
              <div className="flow-caption" style={{left:Math.min(x1,x2)+"%",width:Math.abs(x1-x2)+"%"}}>
                <strong>{e.label}</strong>{e.detail&&<small>{e.detail}</small>}
              </div>
              <svg width="100%" height="16" aria-hidden="true"><defs><marker id={marker+i} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 8 4 0 8z" fill="currentColor"/></marker></defs>
                <circle cx={x1+"%"} cy="8" r="3" fill="currentColor"/><line x1={x1+"%"} x2={x2+"%"} y1="8" y2="8" stroke="currentColor" strokeWidth="2" strokeDasharray={e.reply?"5 3":undefined} markerEnd={"url(#"+marker+i+")"}/></svg>
            </li>;
          })}</ol>
        </div>
      </div>
    </div>
  </section>;
}

function Participant({actor,label}:{actor:Actor;label?:ReactNode}) {
  const Icon=actors[actor].icon;
  return <span className={"flow-actor actor-"+actor}><Icon aria-hidden size={19}/>{label||actors[actor].name}</span>;
}

export function ActorStrip({run}:{run:Run}) {
  const model=run.meta?.model || run.iterations.find(turn=>turn.model)?.model;
  const hasModel=(model && model!=="Salesforce CRM") || run.iterations.length>0;
  const servers=Array.from(new Set(run.mcpTools?.map(tool=>mcpServerName(tool.server))));
  const hasTools=servers.length>0 || run.steps.length>0 || !!run.mcpCallIds?.length;
  return <span className="actor-strip">
    <Participant actor="source" label={run.surface}/><ArrowRight aria-hidden size={18}/>
    <Participant actor="app" label={run.cached?"Horizon cache":"Horizon"}/>
    {!run.cached && (hasModel||hasTools) && <span className="actor-branches">
      {hasModel&&<span><ArrowLeftRight aria-hidden size={17}/><Participant actor="model" label={model?<ModelName id={model}/>:undefined}/></span>}
      {hasTools&&<span><ArrowRight aria-hidden size={17}/><Participant actor="tool" label={servers.join(" · ")||"Tools"}/></span>}
    </span>}
  </span>;
}
