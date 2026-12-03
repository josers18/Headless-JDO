"use client";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {Loader2,X} from "lucide-react";
import {HORIZON_ASK_SUBMIT,HORIZON_PREP_SUBMIT,dispatchHorizonAskSubmit,type HorizonAskSubmitDetail,type HorizonPrepSubmitDetail} from "@/lib/client/horizonEvents";
import {useAgentStream} from "@/lib/client/useAgentStream";
import {useSessionUsage} from "./SessionUsageProvider";
import {isValidPrepPayload} from "@/lib/client/prepDraft";
import {partialStringField} from "@/lib/partialStringField";
import {tryParseJson} from "@/lib/client/jsonStream";
import {profileNarrative,sanitizeNarrative,stripActionsTail} from "@/lib/client/sanitizeNarrative";
import {extractActions} from "@/lib/client/extractActions";
import {extractFollowUps} from "@/lib/client/extractFollowUps";
import {InlineActions,useInlineActions} from "./InlineActions";
import type {PrepMaterial} from "@/lib/salesforce/prepMaterials";
import {PrepMaterials} from "./PrepMaterials";
import {PrepBriefingPanel} from "./PrepBriefingPanel";
import {WhyNowActions} from "./WhyNowActions";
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
  const [material,setMaterial]=useState<PrepMaterial|null>(null);
  const [attempt,retry]=useState(0);
  const [elapsed,setElapsed]=useState(0);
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
    const body=prep?detail:{messages:[...(detail.messages??[]),{role:"user",content:detail.q}],context:detail.context,signalId:detail.signalId,profileAccountId:detail.profileAccountId,source:detail.fromGhost?"ghost":undefined};
    void start(prep?"/api/prep":"/api/ask",body,{description:prep?title+" · "+(detail.clientName||detail.clientId):detail.q,onUsage:bumpLive,onThreadSnapshot:messages=>{history.current=messages;}});
    return ()=>{cancel();};
  },[attempt,request,start,cancel,bumpLive,detail,title]);
  const prep="clientId" in detail;
  useEffect(()=>{
    if(state!=="streaming")return;
    const began=Date.now();
    setElapsed(0);
    const timer=setInterval(()=>setElapsed(Math.floor((Date.now()-began)/1000)),1000);
    return ()=>clearInterval(timer);
  },[state,attempt]);
  const profile = !prep && Boolean(detail.profileAccountId);
  const clean = sanitizeNarrative(profile ? profileNarrative(narrative) : narrative);
  const preview = sanitizeNarrative(profile ? profileNarrative(partial) : partial);
  const parsed=prep?tryParseJson<unknown>(clean):null;
  const {actions,prose}=extractActions(clean);
  const followUps=extractFollowUps(prose);
  const text=stripActionsTail(followUps.prose);
  const structured=/^(?:```(?:json)?\s*)?\{/.test(clean.trim());
  const situation=prep && structured ? partialStringField(clean,"situation") : "";
  const why=prep && structured ? partialStringField(clean,"why_it_matters") : "";
  const valid=prep && isValidPrepPayload(parsed) && Boolean(parsed.situation.trim() || parsed.why_it_matters.trim() || parsed.next_steps.length);
  const empty=state==="done" && !valid && (!text.trim() || (prep && structured));
  const taskRead=steps.find(step=>step.tool==="Read open call-prep tasks" && step.status==="ok");
  const signal=!prep && Boolean(detail.signalId || detail.profileAccountId);
  const recordReads=(prep || signal) ? steps.filter(step=>step.tool.startsWith("Read ") && step.tool!=="Read open call-prep tasks") : [];
  const running=steps.filter(step=>step.status==="running");
  return <dialog className="generation-result" ref={dialog} aria-labelledby="generation-title" onClose={close} onKeyDown={e=>{if(e.key==="Escape")e.stopPropagation();}}>
    <header><h2 id="generation-title">{title}</h2><button aria-label="Close action" onClick={()=>dialog.current?.close()}><X size={24}/></button></header>
    <div className="generation-body">
      <p className="sub">{prep?[detail.clientName,detail.reason].filter(Boolean).join(" · "):detail.q}</p>
      {(state==="streaming" || state==="idle") && <div className="generation-progress">
        <p role="status"><Loader2 size={16} className="animate-spin"/>{progress || (signal ? "Opening the signal investigation…" : "Sending request…")} <small>{elapsed}s</small></p>
        {recordReads.length ? <ul className="prep-read-list">{recordReads.map(step=><li key={step.callId || step.tool}><strong>{step.tool}</strong><span>{step.status==="ok" ? step.preview : step.status==="running" ? "Reading…" : step.preview || "Could not retrieve records"}</span></li>)}</ul> : (running.length ? running : steps.slice(-2)).map((step,i)=><small key={step.callId||i}>{step.server} · {step.tool} · {step.status==="ok"?"completed":step.status}</small>)}
      </div>}
      {prep && <PrepMaterials clientName={detail.clientName} selected={material} onSelect={setMaterial}/>}
      {prep && taskRead?.preview && <details className="prep-task-summary" open={!valid || undefined}><summary>Open Salesforce tasks</summary><ul>{taskRead.preview.split("\n").map((line,i)=><li key={i}>{line}</li>)}</ul></details>}
      {(error || empty) && <div role="alert"><p>{error || "The response contained no usable briefing."}</p><button className="chip" onClick={()=>retry(n=>n+1)}>Try again</button></div>}
      {valid && isValidPrepPayload(parsed) && prep ? <PrepBriefingPanel material={material} clientId={detail.clientId} payload={parsed} actionStatus={actionStatus} onExecute={approveAction}/>:
        prep && structured ? <>{situation && <section><h3>Situation</h3><MarkdownView source={situation}/></section>}{why && <section><h3>Why it matters</h3><MarkdownView source={why}/></section>}</> :
        (preview || text) && <MarkdownView source={text || preview}/>}
      {!prep && detail.profileAccountId && /^001[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(detail.profileAccountId) && state==="done" && text.trim() && !error &&
        <WhyNowActions accountId={detail.profileAccountId} name={detail.profileAccountName || "this account"} answer={text}/>}
      {!!actions.length && <InlineActions actions={actions} status={actionStatus} onApprove={approveAction} onDismiss={dismissAction}/>}
      {!prep && state==="done" && followUps.suggestions.map(q=><button type="button" className="chip" key={q}
        onClick={()=>dispatchHorizonAskSubmit({q,title:"Follow-up",messages:history.current})}>{q}</button>)}
      {(steps.length>0||iterationUsage.length>0||usage) && <ReasoningTrail component={title} steps={steps} iterationUsage={iterationUsage} inferenceMeta={inferenceMeta} usage={usage}/>}
    </div>
  </dialog>;
}
