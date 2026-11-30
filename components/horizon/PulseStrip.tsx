"use client";
import {useEffect,useState} from "react";
import {ReasoningTrail,type Step} from "./ReasoningTrail";
import {useDrafts} from "./DraftsContext";
import {dispatchAction} from "@/lib/client/actions/registry";
import {PULSE_REFRESH_EVENT} from "@/lib/client/rightNowSnooze";

type Overview={overdue?:number;open?:number;meeting?:{Subject:string;StartDateTime:string};calls:{server:string;tool:string;status:"ok"|"error";soql:string;durationMs:number;rows:number}[]};
export function PulseStrip(){
  const [data,setData]=useState<Overview|null>(null);
  const [error,setError]=useState(false);
  const {drafts,statuses}=useDrafts();
  const pending=drafts.filter(d=>!statuses[d.id]||statuses[d.id]?.kind==="idle").length;
  useEffect(()=>{
    const ctrl=new AbortController();
    async function load(){try{
      const res=await fetch("/api/book-overview",{signal:ctrl.signal});
      if(!res.ok)throw Error();setData(await res.json());setError(false);
    }catch{if(!ctrl.signal.aborted)setError(true)}}
    void load();window.addEventListener(PULSE_REFRESH_EVENT,load);window.addEventListener("focus",load);
    return ()=>{ctrl.abort();window.removeEventListener(PULSE_REFRESH_EVENT,load);window.removeEventListener("focus",load)};
  },[]);
  function ask(question:string){void dispatchAction({kind:"investigate",label:"Book overview",question})}
  const steps:Step[]=data?.calls.map(c=>({server:c.server,tool:c.tool,input:{soql:c.soql},status:c.status,durationMs:c.durationMs,preview:c.rows+" rows"}))??[];
  return <div className="strip" data-trace-source="Book overview">
    {error && <span>Book overview unavailable</span>}
    {data?.overdue!=null && <button className="alert" onClick={()=>ask("Show my overdue open tasks.")}>{data.overdue.toLocaleString("en-US")} overdue</button>}
    {data?.meeting && <button onClick={()=>ask("Prepare me for "+data.meeting!.Subject+" at "+data.meeting!.StartDateTime)}>{new Date(data.meeting.StartDateTime).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})} next meeting</button>}
    <button onClick={()=>document.getElementById("drafts")?.scrollIntoView({behavior:"smooth"})}>{pending.toLocaleString("en-US")} pending drafts</button>
    {data?.open!=null && <button onClick={()=>ask("Summarize my open CRM tasks in priority order.")}>{data.open.toLocaleString("en-US")} open tasks</button>}
    {steps.length>0 && <ReasoningTrail component="Book overview" steps={steps}/>}
  </div>;
}
