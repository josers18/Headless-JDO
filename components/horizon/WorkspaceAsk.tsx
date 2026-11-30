"use client";

import { X } from "lucide-react";
import { StudyGlyph } from "@/components/horizon/StudyGlyph";
import { useEffect, useState, useRef } from "react";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { GenerativeActionDialog } from "./GenerativeActionDialog";
import { AskBar } from "./AskBar";
import { SalesforceConversation } from "./SalesforceConversation";

export function WorkspaceAsk({ runtime, label }: { runtime: "horizon" | "models" | "coworker"; label: string }) {
  const pathname = usePathname() ?? "";
  const analyze = /^\/analyze(?:\/|$)/.test(pathname);
  const research = analyze || /^\/ask(?:\/|$)/.test(pathname);
  const inlineInput = analyze ? (pathname.replace(/\/$/, "") === "/analyze" ? "semantic-model-search" : "analyze-thread-input") : "ask-thread-input";
  const launcher=useRef<HTMLButtonElement>(null);
  const [conversationStarted,setConversationStarted]=useState(false);
  const panel = useRef<HTMLElement>(null);
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setMounted(true);
    setOpen(sessionStorage.getItem("hz-ask-open")==="true");
    const shortcut = (e: KeyboardEvent) => {
      if (!research && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("keydown", shortcut);
    };
  }, [research]);
  useEffect(() => {if(mounted)sessionStorage.setItem("hz-ask-open",String(open));},[mounted,open]);
  useEffect(() => {
    if (open) setConversationStarted(true);
    if (open && !research) document.querySelector<HTMLElement>("#workspace-ask input, #workspace-ask textarea")?.focus({ preventScroll: true });
  }, [open,research]);
  useEffect(() => {
    const node=panel.current;
    if (!node || !open || research) return;
    node.showPopover();
    document.body.classList.add("ask-pinned");
    const size = new ResizeObserver(() => document.body.style.setProperty("--ask-height",node.offsetHeight+"px"));
    size.observe(node);
    return () => {size.disconnect();node.hidePopover();document.body.classList.remove("ask-pinned");document.body.style.removeProperty("--ask-height")};
  },[mounted,open,research]);
  const mark = runtime === "horizon" ? "modelChip" : runtime === "models" ? "agentSpark" : "coworkers";
  return <>
    <GenerativeActionDialog/>
    <button ref={launcher} id="ask-launch" title={label}
      aria-controls={research ? inlineInput : "ask-popout"} aria-expanded={research ? undefined : open} onClick={() => { if (research) document.getElementById(inlineInput)?.focus(); else setOpen(!open); }}>
      <StudyGlyph kind={mark}/><span>Ask</span>
    </button>
    {mounted && !research && createPortal(<section ref={panel} id="ask-popout" popover="manual" aria-label="Ask Horizon"><div className="ask-head"><div><strong>Ask Horizon</strong><small>{label}</small></div>
      <button type="button" className="ask-close" aria-label="Close Ask Horizon" onClick={()=>{
        setOpen(false);
        launcher.current?.focus({preventScroll:true});
      }}><X size={20} aria-hidden="true"/></button>
    </div><div id="workspace-ask">
      <div hidden={research || runtime !== "horizon"}><AskBar /></div>
      {!research && runtime !== "horizon" && conversationStarted && <div className="workspace-conversation"><SalesforceConversation mode={runtime} /></div>}
    </div></section>, document.body)}
  </>;
}
