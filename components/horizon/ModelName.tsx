"use client";
import { useEffect,useState } from "react";

let catalog:Promise<Map<string,string>>|undefined;
function names() {
  catalog??=fetch("/api/agent/conversation",{cache:"no-store"}).then(async response=>{
    if(!response.ok)throw Error("Model directory unavailable");
    const body=await response.json();
    return new Map<string,string>(body.models.map((model:{id:string;label:string})=>[model.id,model.label]));
  }).catch(error=>{catalog=undefined;throw error;});
  return catalog;
}
export function ModelName({id}:{id:string}) {
  const configured=id.includes("__");
  const [entry,setEntry]=useState<{id:string;label:string}>();
  useEffect(()=>{
    if(!configured)return;
    let live=true;
    void names().then(labels=>{const label=labels.get(id);if(live && label && label!==id)setEntry({id,label});}).catch(()=>{});
    return ()=>{live=false;};
  },[configured,id]);
  const fallback=configured?id.replace(/^.*?__(?:Default)?/,"").replace(/^VertexAI(?=Gemini)/,"").replace(/([a-z])([A-Z0-9])/g,"$1 $2").replace(/([0-9])([A-Z])/g,"$1 $2"):id;
  return <span title={id}>{entry?.id===id?entry.label:fallback}</span>;
}
export function ModelNames({ids}:{ids:string[]}) {
  return <>{ids.map((id,i)=><span key={id}>{i>0?" · ":""}<ModelName id={id}/></span>)}</>;
}
