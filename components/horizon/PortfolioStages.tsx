"use client";
import { useEffect, useState } from "react";
import type { Step } from "./ReasoningTrail";
import { HORIZON_REFRESH_PULSE } from "@/lib/client/horizonEvents";
import { useSfInstanceUrl } from "./SfInstanceProvider";
import { lightningRecordViewUrl } from "@/lib/salesforce/recordLink";
import { dispatchAction } from "@/lib/client/actions/registry";
import { BriefRichText } from "./BriefRichText";

type Stages = {
  relationshipCount?:number;reviewsDue?:number;
  relationships: {Id:string;Name:string}[];
  calls: {server:string;tool:string;status:"ok"|"error";soql:string;durationMs:number;rows:number}[];
  stages: {StageName:string;total:number}[];
  opportunity: {Name:string; AccountId:string|null; Account:{Name:string}|null; Amount:number; displayAmount?:string; StageName:string; CloseDate:string} | null;
};
const amount = new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:1});

export function PortfolioStages({onCalls}:{onCalls:(steps:Step[])=>void}) {
  const instance = useSfInstanceUrl();
  const [error,setError] = useState(false);
  const [data,setData] = useState<Stages|null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    async function refresh() {
      try {
        const response = await fetch("/api/portfolio-stage", {signal:ctrl.signal});
        if (!response.ok) throw Error("Salesforce query returned HTTP "+response.status);
        const next:Stages = await response.json();
        setError(false);setData(next);
        onCalls(next.calls.map(call=>({server:call.server,tool:call.tool,status:call.status,input:{soql:call.soql},durationMs:call.durationMs,preview:call.rows+" rows"})));
      } catch (error) {
        if (!ctrl.signal.aborted) {
          setError(true);
          onCalls([{server:"Salesforce REST",tool:"Portfolio stages",status:"error",preview:error instanceof Error ? error.message : "Query unavailable"}]);
        }
      }
    }
    void refresh();
    window.addEventListener(HORIZON_REFRESH_PULSE,refresh);
    return () => {ctrl.abort();window.removeEventListener(HORIZON_REFRESH_PULSE,refresh)};
  }, [onCalls]);
  const deal=data?.opportunity;
  const retry = <button onClick={()=>window.dispatchEvent(new Event(HORIZON_REFRESH_PULSE))}>Retry portfolio</button>;
  if (!data) return <p role="status">{error ? <>Portfolio unavailable. {retry}</> : "Loading portfolio…"}</p>;
  const links = data.relationships.length > 0 && instance && <details id="pulse-relationships"><summary>Relationships</summary><ul>{data.relationships.map(a=><li key={a.Id}><a href={lightningRecordViewUrl(instance,a.Id) ?? undefined}>{a.Name}</a></li>)}</ul></details>;
  const warning = (error || data.calls.some(c=>c.status==="error")) && <p role="status">Some portfolio data is unavailable. {retry}</p>;
  if (!deal) return <>{warning}{data.calls[1]?.status==="ok" && <p>No open deals with a recorded amount.</p>}{links}</>;

  const accountUrl = instance && deal.AccountId ? lightningRecordViewUrl(instance,deal.AccountId) : null;
  const total = data.stages.reduce((sum,row)=>sum+row.total,0);
  const leaders = data.stages.slice(0,2);
  const remaining = total-leaders.reduce((sum,row)=>sum+row.total,0);
  const groups = remaining>0 ? [...leaders,{StageName:"Other stages",total:remaining}] : leaders;
  const currencyMark = deal.displayAmount?.match(/^[^\d\s.,+-]+|[^\d\s.,+-]+$/u)?.[0];
  const share = total > 0 && deal.Amount > 0 && deal.Amount <= total ? deal.Amount / total : null;
  const shareLabel = share !== null && share < .01 ? "<1%" : new Intl.NumberFormat("en-US",{style:"percent"}).format(share ?? 0);
  const formatAmount = (value:number) => currencyMark && /^[A-Z]{3}$/.test(currencyMark)
    ? new Intl.NumberFormat("en-US",{style:"currency",currency:currencyMark,notation:"compact",maximumFractionDigits:1}).format(value)
    : (currencyMark || "") + amount.format(value);
  return <>
    <div className="pulse-headline">
      <p className="big" title={deal.displayAmount}>{formatAmount(deal.Amount)}</p>
      {share !== null && <div className="pulse-share">
        <span className="pulse-share-ring" aria-hidden="true" style={{backgroundImage:`conic-gradient(var(--brand-link,var(--violet)) ${share*100}%,var(--rule) 0)`}}/>
        <span><b>{shareLabel}</b> of open pipeline</span>
      </div>}
    </div>
    <h3><BriefRichText text={deal.Name} clientId={deal.AccountId ?? undefined} clientName={deal.Account?.Name}/></h3>
    {deal.Account && accountUrl && <a className="profile-link" href={accountUrl}>{deal.Account.Name}</a>}
    <p>{deal.StageName} · Due {deal.CloseDate}</p>
    <div className="segments" aria-hidden>{groups.map(s=><i key={s.StageName} style={{flex:s.total}}/>)}</div>
    <div className="legend">{groups.map(s=><span key={s.StageName}>{s.StageName} {amount.format(s.total)}</span>)}</div>
    <details id="pulse-breakdown"><summary>Inspect stage breakdown</summary><table><thead><tr><th>Stage</th><th>Open amount</th></tr></thead><tbody>{data.stages.map(s=><tr key={s.StageName}><td>{s.StageName}</td><td>{amount.format(s.total)}</td></tr>)}</tbody></table></details>
    <div className="bookmetrics pulse-summary">
      <div><strong>{formatAmount(total)}</strong><button onClick={()=>{const d=document.querySelector<HTMLDetailsElement>("#pulse-breakdown");if(d)d.open=!d.open}}>Open pipeline</button></div>
      <div><strong>{data.relationshipCount?.toLocaleString("en-US") ?? "—"}</strong><button onClick={()=>{const d=document.querySelector<HTMLDetailsElement>("#pulse-relationships");if(d)d.open=!d.open}}>Relationships</button></div>
      <div><strong>{data.reviewsDue?.toLocaleString("en-US") ?? "—"}</strong><button onClick={()=>void dispatchAction({kind:"investigate",label:"Reviews due",question:"List my open CRM review tasks due today or earlier."})}>Reviews due</button></div>
    </div>
    {links}{warning}
  </>;
}
