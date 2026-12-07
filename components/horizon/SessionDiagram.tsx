"use client";

import { Activity, Boxes, ChevronRight, Monitor, Network, Server } from "lucide-react";
import { runCallLabel, type Run, type Wire } from "@/lib/client/siteTelemetry";
import { mcpServerName } from "@/lib/mcp/displayNames";

export type SessionEvent = {
  id:string; label:string; at:number; status?:string; run?:Run; call?:Wire;
};

export function SessionDiagram({events,open}:{events:SessionEvent[];open:(id:string)=>void}) {
  const sources=new Map<string,SessionEvent[]>();
  for(const event of events) {
    const source=event.run?.surface ?? "Unlinked backend requests";
    const group=sources.get(source);
    if(group)group.push(event);
    else sources.set(source,[event]);
  }
  return <section aria-label="Session diagram" className="session-diagram">
    <div className="session-root"><Network aria-hidden size={22}/><div><strong>This session</strong><small>{events.length} {events.length===1?"event":"events"}</small></div></div>
    <ul className="session-branches">{Array.from(sources,([source,items])=>
      <li key={source} className="session-branch">
        <div className="session-source">{items[0]?.run?<Monitor size={17}/>:<Server size={17}/>}<strong>{source}</strong></div>
        <ul className="session-events">{items.map(event=>{
          const run=event.run;
          const servers=Array.from(new Set(run?.mcpTools?.map(tool=>mcpServerName(tool.server))));
          return <li key={event.id}><button type="button" aria-label={"View trajectory for "+event.label} onClick={()=>open(event.id)}>
            <span className="session-event-title"><strong>{run?"#"+run.number+" · "+(run.description||run.surface):event.label}</strong>
              <span className="session-event-status"><Activity size={13}/>{event.status||"Recorded"}</span><ChevronRight size={16}/></span>
            <small>{run?[new Date(event.at).toLocaleTimeString(),run.cached?"Cache replay":run.meta?.backend,runCallLabel(run)].filter(Boolean).join(" · "):new Date(event.at).toLocaleTimeString()}</small>
            {servers.length>0&&<span className="session-destinations"><Boxes size={14}/>{servers.join(" · ")}</span>}
          </button></li>;
        })}</ul>
      </li>)}</ul>
  </section>;
}
