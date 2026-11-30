"use client";
import { useEffect,useState } from "react";
import { ASK_THREAD_STORAGE_KEY } from "@/types/ask-thread";

export function PortfolioSwitcher(){
  const [owners,setOwners]=useState<{id:string;name:string;accounts:number}[]>([]);
  const [current,setCurrent]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(true),[attempt,retry]=useState(0);
  useEffect(()=>{
    const ctrl=new AbortController();
    setBusy(true);setError("");
    fetch("/api/portfolio-owner",{signal:ctrl.signal}).then(async r=>{
      if(!r.ok)throw Error();
      const data=await r.json();
      setCurrent(data.selected?.id??"");setOwners(data.owners.filter((o:{id:string})=>o.id!==data.actor));
    }).catch(()=>{if(!ctrl.signal.aborted)setError("Could not load portfolios.");}).finally(()=>{if(!ctrl.signal.aborted)setBusy(false);});
    return ()=>ctrl.abort();
  },[attempt]);
  async function switchBook(id:string){
    setBusy(true);setError("");
    try{
      const r=await fetch("/api/portfolio-owner",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:id||null})});
      if(!r.ok)throw Error();
      try{sessionStorage.removeItem(ASK_THREAD_STORAGE_KEY);}catch{}
      window.location.assign("/");
    }catch{setError("Could not switch portfolios.");setBusy(false);}
  }
  return <div className="portfolio-switch"><label>Viewing portfolio <select aria-label="Viewing portfolio" value={current} disabled={busy} onChange={e=>void switchBook(e.target.value)}>
    <option value="">My portfolio</option>{owners.map(o=><option key={o.id} value={o.id}>{o.name} · {o.accounts.toLocaleString()} accounts</option>)}
  </select></label>{error && <small role="alert">{error} <button onClick={()=>retry(n=>n+1)}>Retry</button></small>}</div>;
}
