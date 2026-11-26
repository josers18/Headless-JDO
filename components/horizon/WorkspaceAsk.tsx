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
  const research = /^\/ask(?:\/|$)/.test(usePathname() ?? "");
  const launcher=useRef<HTMLButtonElement>(null);
  const [conversationStarted,setConversationStarted]=useState(false);
  const panel = useRef<HTMLElement>(null);
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setMounted(true);
    setOpen(sessionStorage.getItem("hz-ask-open")==="true");
    const showData = () => {setOpen(true);};
    window.addEventListener("horizon:open-data-ask",showData);
    const shortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("horizon:open-data-ask",showData);
      window.removeEventListener("keydown", shortcut);
    };
  }, []);
  useEffect(() => {if(mounted)sessionStorage.setItem("hz-ask-open",String(open));},[mounted,open]);
  useEffect(() => {
    if (open) setConversationStarted(true);
    if (open) document.querySelector<HTMLElement>("#workspace-ask input, #workspace-ask textarea")?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    const node=panel.current;
    if (!node || !open) return;
    node.showPopover();
    document.body.classList.add("ask-pinned");
    const size = new ResizeObserver(() => document.body.style.setProperty("--ask-height",node.offsetHeight+"px"));
    size.observe(node);
    return () => {size.disconnect();node.hidePopover();document.body.classList.remove("ask-pinned");document.body.style.removeProperty("--ask-height")};
  },[mounted,open]);
  const mark = runtime === "horizon" ? "modelChip" : runtime === "models" ? "agentSpark" : "coworkers";
  return <>
    <GenerativeActionDialog/>
    <button ref={launcher} id="ask-launch" title={label}
      aria-controls="ask-popout" aria-expanded={open} onClick={() => { setOpen(!open); }}>
      <StudyGlyph kind={mark}/><span>Ask</span>
    </button>
    {mounted && createPortal(<section ref={panel} id="ask-popout" popover="manual" aria-label="Ask Horizon"><div className="ask-head"><div><strong>Ask Horizon</strong><small>{label}</small></div>
      <button type="button" className="ask-close" aria-label="Close Ask Horizon" onClick={()=>{
        setOpen(false);
        launcher.current?.focus({preventScroll:true});
      }}><X size={20} aria-hidden="true"/></button>
    </div><div id="workspace-ask">
      {research && <div id="ask-data-composer-slot"/>}
      <div hidden={research || runtime !== "horizon"}><AskBar /></div>
      {!research && runtime !== "horizon" && conversationStarted && <div className="workspace-conversation"><SalesforceConversation mode={runtime} /></div>}
    </div></section>, document.body)}
  </>;
}
