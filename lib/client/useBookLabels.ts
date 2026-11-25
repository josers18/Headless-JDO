"use client";
import {useEffect,useState} from "react";
export function useBookLabels(ids:(string|undefined)[]){
  const key=[...new Set(ids.filter((id):id is string=>!!id&&/^(001|003|006|00T|500)\w{12}(?:\w{3})?$/.test(id)))].sort().slice(0,25).join(",");
  const [labels,setLabels]=useState<Record<string,string>>({});
  useEffect(()=>{
    if(!key)return;
    const ctrl=new AbortController();
    fetch("/api/book-labels?ids="+encodeURIComponent(key),{signal:ctrl.signal}).then(async r=>{if(r.ok)setLabels(await r.json())}).catch(()=>{});
    return ()=>ctrl.abort();
  },[key]);
  return labels;
}
