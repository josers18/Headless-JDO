import { ClipboardList, Briefcase, Mail } from "lucide-react";
import { useSfInstanceUrl } from "./SfInstanceProvider";
import { dispatchAction } from "@/lib/client/actions/registry";

function nextStep(answer:string) {
  const paragraphs = answer.replace(/\[([^\]]+)\]\([^)]+\)/g,"$1").replace(/[*#_]/g,"").trim().split(/\n\s*\n/);
  for (let index=0; index<paragraphs.length; index++) {
    const match = /^(?:one |recommended )?next steps?\b\s*[:–—-]?\s*([\s\S]*)$/i.exec(paragraphs[index]!.trim());
    if (match) return (match[1]?.trim() || paragraphs[index+1]?.trim() || "").slice(0,700);
  }
  return "";
}

export function WhyNowActions({accountId,name,answer}:{accountId:string;name:string;answer:string}) {
  const instance = useSfInstanceUrl();
  const recommendation = nextStep(answer) || "Follow up on the relationship review for "+name+".";
  function newRecord(object:"Task"|"Case") {
    const url=new URL("/lightning/o/"+object+"/new",instance!);
    const fields={
      [object==="Task"?"WhatId":"AccountId"]:accountId,
      Subject:(object==="Task"?"Follow up with ":"Relationship inquiry for ")+name,
      Description:recommendation,
    };
    url.searchParams.set("defaultFieldValues",Object.entries(fields).map(([k,v])=>k+"="+encodeURIComponent(v)).join(","));
    return url.href;
  }
  return <section className="why-actions" aria-label="Suggested actions">
    <h3>Suggested actions</h3>
    <div>
      {instance && <a href={newRecord("Task")} target="_blank" rel="noopener noreferrer"><ClipboardList size={16}/>Create task</a>}
      {instance && <a href={newRecord("Case")} target="_blank" rel="noopener noreferrer"><Briefcase size={16}/>Create case</a>}
      <button type="button" onClick={()=>void dispatchAction({kind:"draft_email",label:"Draft follow-up email",clientId:accountId,clientName:name,reason:recommendation,context:answer.slice(0,2200)})}><Mail size={16}/>Draft follow-up email</button>
    </div>
  </section>;
}
