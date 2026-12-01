"use client";
import { AccountDetails } from "./AccountDetails";
import { useEffect, useState } from "react";
import { BookUser, Building2, CalendarDays, CircleDollarSign, Compass, Fingerprint, Flag, Layers, MapPin, Settings, ShieldCheck, Wallet, type LucideIcon } from "lucide-react";
import type { readProfileSections } from "@/lib/salesforce/profilePreview";

type Sections = Awaited<ReturnType<typeof readProfileSections>>;

const emptySections = {
  "Financial accounts": "No financial accounts are linked to this account.",
  "Financial goals": "No financial goals are linked to this account.",
  "Recent life events": "No recent life events were found for this account.",
  "Account details": "No populated account details were returned.",
} as const;
type SectionTitle = keyof typeof emptySections;
const choices = Object.keys(emptySections) as SectionTitle[];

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
  const [selected,setSelected] = useState<SectionTitle | null>(null);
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
  const active = selected ?? choices.find(title=>records?.lists.some(list=>list.title===title && list.rows.length)) ?? "Account details";
  const list = records?.lists.find(item=>item.title===active);
  const unavailable = failed || records?.unavailable.includes(active);
  const hasDetails = active==="Account details" && Boolean(records?.groups.length);
  return <div className="profile-record-sections">
    {!records && !failed && <p role="status">Loading account details and financial relationships…</p>}
    <div className="record-navigation" role="group" aria-label="Profile sections">
      {choices.map(title=><button key={title} type="button" aria-pressed={active===title} onClick={()=>setSelected(title)}>
        <SectionIcon title={title}/>{title}
      </button>)}
    </div>
    {hasDetails && records && <AccountDetails groups={records.groups}/>}
    {list && list.rows.length > 0 && <section className="record-panel"><h3>{list.title}</h3>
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
    {unavailable ? <p role="status">Salesforce could not load {active.toLowerCase()}. <button type="button" onClick={()=>setAttempt(value=>value+1)}>Retry record lookup</button></p> :
      records && !hasDetails && !list?.rows.length && <section className="record-panel"><h3>{active}</h3><p>{emptySections[active]}</p></section>}

  </div>;
}
