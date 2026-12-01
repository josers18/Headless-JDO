"use client";
import { useEffect, useState } from "react";
import type { readProfileSections } from "@/lib/salesforce/profilePreview";

type Sections = Awaited<ReturnType<typeof readProfileSections>>;

export function ProfileRecordSections({id}:{id:string}) {
  const [records,setRecords] = useState<Sections | null>(null);
  const [failed,setFailed] = useState(false);
  const [attempt,setAttempt] = useState(0);
  useEffect(()=>{
    const controller = new AbortController();
    setFailed(false);
    fetch("/api/client/"+encodeURIComponent(id)+"/records",{signal:controller.signal,cache:"no-store"})
      .then(async response=>{
        if (!response.ok) throw Error("Record lookup failed");
        const data:Sections = await response.json();
        if (!controller.signal.aborted) setRecords(data);
      }).catch(()=>{ if (!controller.signal.aborted) setFailed(true); });
    return ()=>controller.abort();
  },[id,attempt]);
  const unavailable = records?.unavailable.join(", ");
  return <div className="profile-record-sections">
    {!records && !failed && <p role="status">Loading account details and financial relationships…</p>}
    {Boolean(records?.groups.length) && <section className="profile-section"><h3>Account details</h3>
      {records?.groups.map((group,i)=><details className="profile-field-group" key={group.title+i} open={i===0}>
        <summary>{group.title} <small>({group.fields.length})</small></summary>
        <dl className="profile-values">{group.fields.map((field,j)=><div key={j}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}</dl>
      </details>)}
    </section>}
    {records?.lists.map(list=><section className="profile-section" key={list.title}>
      <h3>{list.title}</h3>
      <ul>{list.rows.map(row=><li key={row.id} className="profile-related-record">
        <strong>{row.name}</strong>
        <dl className="profile-values">{row.fields.map(field=><div key={field.label}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}</dl>
      </li>)}</ul>
      {list.rows.length===20 && <small>Showing the first 20 records.</small>}
    </section>)}
    {(failed || unavailable) && <p role="status">{failed ? "Account details could not be retrieved." : "Unavailable from Salesforce: "+unavailable+"."} <button type="button" onClick={()=>setAttempt(value=>value+1)}>Retry record lookup</button></p>}
  </div>;
}
