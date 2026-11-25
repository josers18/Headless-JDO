"use client";
import { useEffect, useState } from "react";
import type { Step } from "./ReasoningTrail";
import { HORIZON_REFRESH_PULSE } from "@/lib/client/horizonEvents";
import { useSfInstanceUrl } from "./SfInstanceProvider";
import { lightningRecordViewUrl } from "@/lib/salesforce/recordLink";
import { BriefRichText } from "./BriefRichText";

type Stages = {
  calls: {soql:string;durationMs:number;rows:number}[];
  stages: {StageName:string;total:number}[];
  opportunity: {Name:string; AccountId:string|null; Account:{Name:string}|null; Amount:number; displayAmount?:string; StageName:string; CloseDate:string} | null;
};
const amount = new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:1});

export function PortfolioStages({onCalls}:{onCalls:(steps:Step[])=>void}) {
  const instance = useSfInstanceUrl();
  const [data,setData] = useState<Stages|null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    async function refresh() {
      try {
        const response = await fetch("/api/portfolio-stage", {signal:ctrl.signal});
        if (!response.ok) throw Error("Salesforce query returned HTTP "+response.status);
        const next:Stages = await response.json();
        setData(next);
        onCalls(next.calls.map(call=>({server:"Salesforce REST",tool:"SOQL",status:"ok",input:{soql:call.soql},preview:call.rows+" rows · "+call.durationMs+" ms"})));
      } catch (error) {
        if (!ctrl.signal.aborted) {
          setData(null);
          onCalls([{server:"Salesforce REST",tool:"Portfolio stages",status:"error",preview:error instanceof Error ? error.message : "Query unavailable"}]);
        }
      }
    }
    void refresh();
    window.addEventListener(HORIZON_REFRESH_PULSE,refresh);
    return () => {ctrl.abort();window.removeEventListener(HORIZON_REFRESH_PULSE,refresh)};
  }, [onCalls]);
  const deal=data?.opportunity;
  if (!deal || !data) return null;

  const accountUrl = instance && deal.AccountId ? lightningRecordViewUrl(instance,deal.AccountId) : null;
  const total = data.stages.reduce((sum,row)=>sum+row.total,0);
  const leaders = data.stages.slice(0,2);
  const remaining = total-leaders.reduce((sum,row)=>sum+row.total,0);
  const groups = remaining>0 ? [...leaders,{StageName:"Other stages",total:remaining}] : leaders;
  const currencyMark = deal.displayAmount?.match(/^[^\d\s.,+-]+|[^\d\s.,+-]+$/u)?.[0];
  const leadingAmount = currencyMark && /^[A-Z]{3}$/.test(currencyMark)
    ? new Intl.NumberFormat("en-US",{style:"currency",currency:currencyMark,notation:"compact",maximumFractionDigits:1}).format(deal.Amount)
    : (currencyMark || "") + amount.format(deal.Amount);
  return <>
    <p className="big" title={deal.displayAmount}>{leadingAmount}</p>
    <h3><BriefRichText text={deal.Name} clientId={deal.AccountId ?? undefined} clientName={deal.Account?.Name}/></h3>
    {deal.Account && accountUrl && <a className="profile-link" href={accountUrl}>{deal.Account.Name}</a>}
    <p>{deal.StageName} · Due {deal.CloseDate}</p>
    <div className="segments" aria-hidden>{groups.map(s=><i key={s.StageName} style={{flex:s.total}}/>)}</div>
    <div className="legend">{groups.map(s=><span key={s.StageName}>{s.StageName} {Math.round(100*s.total/total)}%</span>)}</div>
    <details><summary>Inspect stage breakdown</summary><table><thead><tr><th>Stage</th><th>Open amount</th></tr></thead><tbody>{data.stages.map(s=><tr key={s.StageName}><td>{s.StageName}</td><td>{amount.format(s.total)}</td></tr>)}</tbody></table></details>
  </>;
}
