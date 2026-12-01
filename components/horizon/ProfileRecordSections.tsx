"use client";
import { useEffect, useState } from "react";
import { BookUser, Building2, CalendarDays, ChevronDown, CircleDollarSign, Compass, Fingerprint, Flag, Layers, MapPin, Settings, ShieldCheck, Wallet, type LucideIcon } from "lucide-react";
import type { readProfileSections } from "@/lib/salesforce/profilePreview";

type Sections = Awaited<ReturnType<typeof readProfileSections>>;

const icons: Record<string, LucideIcon> = {
  "Financial accounts": Wallet, "Financial goals": Flag, "Recent life events": CalendarDays,
  "Account details": BookUser, "Account Information": Building2, "Know Your Client": ShieldCheck,
  "Client Services": Compass, "Customer Finances": CircleDollarSign, "Address Information": MapPin,
  "Customer 360": Fingerprint, "System Information": Settings,
};

function SectionIcon({title}:{title:string}) {
  const Icon = icons[title] ?? Layers;
  return <Icon size={18} strokeWidth={1.7} aria-hidden="true"/>;
}

export function ProfileRecordSections({id}:{id:string}) {
  const [records,setRecords] = useState<Sections | null>(null);
  const [selected,setSelected] = useState("");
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
  const choices = [...(records?.lists.map(list=>list.title) ?? []), ...(records?.groups.length ? ["Account details"] : [])];
  const active = choices.includes(selected) ? selected : choices[0];
  const list = records?.lists.find(item=>item.title===active);
  return <div className="profile-record-sections">
    {!records && !failed && <p role="status">Loading account details and financial relationships…</p>}
    {choices.length > 1 && <div className="record-navigation" role="group" aria-label="Profile sections">
      {choices.map(title=><button key={title} type="button" aria-pressed={active===title} onClick={()=>setSelected(title)}>
        <SectionIcon title={title}/>{title}
      </button>)}
    </div>}
    {active==="Account details" && <section className="record-panel"><h3>Account details</h3>
      <div className="record-groups">{records?.groups.map((group,i)=><details className="profile-field-group" key={group.title+i} open={i===0}>
        <summary><SectionIcon title={group.title}/><span>{group.title}</span><small>{group.fields.length} fields</small><ChevronDown size={15} aria-hidden="true"/></summary>
        <dl className="profile-values">{group.fields.map((field,j)=><div key={j}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}</dl>
      </details>)}</div>
    </section>}
    {list && <section className="record-panel"><h3>{list.title}</h3>
      <ul className={list.title==="Recent life events" ? "profile-timeline" : "profile-account-ledger"}>{list.rows.map(row=>{
        const balance = row.fields.find(f=>f.label==="Balance");
        return <li key={row.id} className="ledger-entry">
          <span className="ledger-mark"><SectionIcon title={list.title}/></span>
          <div className="ledger-content"><strong>{row.name}</strong>
            <dl className="ledger-data">{row.fields.filter(f=>f!==balance).map(field=><div key={field.label}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}</dl>
            {row.progress != null && <div className="goal-meter"><progress max={100} value={Math.max(0,Math.min(100,row.progress))} aria-label="Goal progress"/><small>{row.progress}% of target</small></div>}
          </div>
          {balance && <div className="ledger-balance"><small>Balance</small><strong>{balance.value}</strong></div>}
        </li>;
      })}</ul>
      {list.rows.length===20 && <small>Showing the first 20 records.</small>}
    </section>}
    {(failed || unavailable) && <p role="status">{failed ? "Account details could not be retrieved." : "Unavailable from Salesforce: "+unavailable+"."} <button type="button" onClick={()=>setAttempt(value=>value+1)}>Retry record lookup</button></p>}
  </div>;
}
