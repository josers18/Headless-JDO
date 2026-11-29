"use client";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {X} from "lucide-react";
import {HORIZON_ASK_SUBMIT,HORIZON_PREP_SUBMIT,dispatchHorizonAskSubmit,type HorizonAskSubmitDetail,type HorizonPrepSubmitDetail} from "@/lib/client/horizonEvents";
import {useAgentStream} from "@/lib/client/useAgentStream";
import {useSessionUsage} from "./SessionUsageProvider";
import {isValidPrepPayload} from "@/lib/client/prepDraft";
import {tryParseJson} from "@/lib/client/jsonStream";
import {sanitizeNarrative,stripActionsTail} from "@/lib/client/sanitizeNarrative";
import {extractActions} from "@/lib/client/extractActions";
import {extractFollowUps} from "@/lib/client/extractFollowUps";
import {InlineActions,useInlineActions} from "./InlineActions";
import {PrepBriefingPanel} from "./PrepBriefingPanel";
import {MarkdownView} from "./MarkdownView";
import type {AskThreadMessage} from "@/types/ask-thread";
import {ReasoningTrail} from "./ReasoningTrail";

type Request = {key:number;title:string;detail:HorizonAskSubmitDetail|HorizonPrepSubmitDetail};

export function GenerativeActionDialog(){
  const [request,setRequest]=useState<Request|null>(null);
  const sequence=useRef(0);
  useEffect(()=>{
    function ask(event:Event){
      const detail=(event as CustomEvent<HorizonAskSubmitDetail>).detail;
      if(detail?.q)setRequest({key:++sequence.current,title:detail.title||"Suggested question",detail});
    }
    function prep(event:Event){
      const detail=(event as CustomEvent<HorizonPrepSubmitDetail>).detail;
      if(detail?.clientId)setRequest({key:++sequence.current,title:"Prepare a call",detail});
    }
    window.addEventListener(HORIZON_ASK_SUBMIT,ask);
    window.addEventListener(HORIZON_PREP_SUBMIT,prep);
    return ()=>{window.removeEventListener(HORIZON_ASK_SUBMIT,ask);window.removeEventListener(HORIZON_PREP_SUBMIT,prep);};
  },[]);
  return request && createPortal(<ActionResult key={request.key} request={request} close={()=>setRequest(null)}/>,document.body);
}

function ActionResult({request,close}:{request:Request;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const {start,cancel,state,progress,partial,narrative,steps,inferenceMeta,iterationUsage,usage,error}=useAgentStream();
  const {bumpLive}=useSessionUsage();
  const {actionStatus,approveAction,dismissAction}=useInlineActions();
  const history=useRef<AskThreadMessage[]>([]);
  const {detail,title}=request;
  useEffect(()=>{
    const el=dialog.current!;
    if(!el.open)el.showModal();
    const prep="clientId" in detail;
    const body=prep?detail:{messages:[...(detail.messages??[]),{role:"user",content:detail.q}],context:detail.context,source:detail.fromGhost?"ghost":undefined};
    void start(prep?"/api/prep":"/api/ask",body,{description:prep?title+" · "+(detail.clientName||detail.clientId):detail.q,onUsage:bumpLive,onThreadSnapshot:messages=>{history.current=messages;}});
    return ()=>{cancel();};
  },[request,start,cancel,bumpLive,detail,title]);
  const prep="clientId" in detail;
  const clean=sanitizeNarrative(narrative);
  const parsed=prep?tryParseJson<unknown>(clean):null;
  const {actions,prose}=extractActions(clean);
  const followUps=extractFollowUps(prose);
  const text=stripActionsTail(followUps.prose);
  return <dialog className="generation-result" ref={dialog} aria-labelledby="generation-title" onClose={close} onKeyDown={e=>{if(e.key==="Escape")e.stopPropagation();}}>
    <header><h2 id="generation-title">{title}</h2><button aria-label="Close action" onClick={()=>dialog.current?.close()}><X size={24}/></button></header>
    <div className="generation-body">
      <p className="sub">{prep?[detail.clientName,detail.reason].filter(Boolean).join(" · "):detail.q}</p>
      {error && <p role="alert">{error}</p>}
      {(!text||prep) && state!=="done" && !error && <p role="status">{progress || (steps.at(-1)?.status === "running" ? "Running " + steps.at(-1)?.tool + "…" : "Generating " + (prep?"briefing":"response")+"…")}</p>}
      {state==="streaming" && partial && <MarkdownView source={partial}/>}
      {prep && isValidPrepPayload(parsed)?<PrepBriefingPanel clientId={detail.clientId} payload={parsed} actionStatus={actionStatus} onExecute={approveAction}/>:
        (!prep || state==="done") && text && <MarkdownView source={text}/>}
      {!!actions.length && <InlineActions actions={actions} status={actionStatus} onApprove={approveAction} onDismiss={dismissAction}/>}
      {!prep && state==="done" && followUps.suggestions.map(q=><button type="button" className="chip" key={q}
        onClick={()=>dispatchHorizonAskSubmit({q,title:"Follow-up",messages:history.current})}>{q}</button>)}
      {(steps.length>0||iterationUsage.length>0||usage) && <ReasoningTrail component={title} steps={steps} iterationUsage={iterationUsage} inferenceMeta={inferenceMeta} usage={usage}/>}
    </div>
  </dialog>;
}
