"use client";
import { useEffect, useState } from "react";
import { ReasoningTrail, type Step } from "./ReasoningTrail";
import { bookCallStep } from "@/lib/client/useBookLabels";
export function BriefContacts({id,onOpen}:{id:string;onOpen:(id:string,name:string)=>void}) {
  const [rows,setRows]=useState<{Id:string;Name:string;Title?:string}[]|null>(null);
  const [step,setStep]=useState<Step>();
  const [error,setError]=useState(false);
  useEffect(()=>{
    const ctrl=new AbortController();
    setStep(undefined);setRows(null);setError(false);
    fetch("/api/book-contacts?id="+encodeURIComponent(id),{signal:ctrl.signal})
      .then(async r=>{if(!r.ok) throw Error();const data=await r.json();if(!ctrl.signal.aborted){setRows(data.contacts);setStep(bookCallStep(data.call));}})
      .catch(()=>{if(!ctrl.signal.aborted)setError(true);});
    return ()=>ctrl.abort();
  },[id]);
  return <section aria-label="Related contacts"><h3>Contacts</h3>{error?"Contacts unavailable.":!rows?"Loading contacts…":!rows.length?"No contacts found.":<ul>{rows.map(c=><li key={c.Id}><button className="profile-link" onClick={()=>onOpen(c.Id,c.Name)}>{c.Name}</button> {c.Title}</li>)}</ul>}{step && <ReasoningTrail component="Related contacts" steps={[step]}/>}</section>;
}
