"use client";
import {useEffect,useState} from "react";
import type { Step } from "@/components/horizon/ReasoningTrail";
type BookCall = {server:string;tool:string;soql:string;durationMs:number;rows:number;status:"ok"|"error"};
export function bookCallStep(call: BookCall): Step {
  return {server:call.server, tool:call.tool, status:call.status, input:{soql:call.soql},
    durationMs:call.durationMs, preview:call.rows+" rows"};
}
export function useBookLabels(ids:(string|undefined)[]){
  const key=[...new Set(ids.filter((id):id is string=>!!id&&/^(001|003|006|00T|500)\w{12}(?:\w{3})?$/.test(id)))].sort().slice(0,25).join(",");
  const [result,setResult]=useState<{key:string;labels:Record<string,string>;steps:Step[]}>();
  useEffect(()=>{
    if(!key)return;
    const ctrl=new AbortController();
    fetch("/api/book-labels?trace=1&ids="+encodeURIComponent(key),{signal:ctrl.signal}).then(async r=>{
      if(!r.ok)return;
      const {labels,calls}=await r.json();
      if(!ctrl.signal.aborted)setResult({key,labels,steps:calls.map(bookCallStep)});
    }).catch(()=>{});
    return ()=>ctrl.abort();
  },[key]);
  return result?.key===key ? result : {labels:{} as Record<string,string>,steps:[]};
}
