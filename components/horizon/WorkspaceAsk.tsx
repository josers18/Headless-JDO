"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Cpu, MessagesSquare, Sparkles } from "lucide-react";
import { HORIZON_ASK_SUBMIT, HORIZON_PREP_SUBMIT } from "@/lib/client/horizonEvents";
import { AskBar } from "./AskBar";
import { SalesforceConversation } from "./SalesforceConversation";

export function WorkspaceAsk({ runtime, label }: { runtime: "horizon" | "models" | "coworker"; label: string }) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [prep, setPrep] = useState(false);
  useEffect(() => {
    setMounted(true);
    setOpen(sessionStorage.getItem("hz-ask-open")==="true");
    const show = () => { setPrep(true); setOpen(true); };
    const shortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener(HORIZON_ASK_SUBMIT, show);
    window.addEventListener(HORIZON_PREP_SUBMIT, show);
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener(HORIZON_ASK_SUBMIT, show);
      window.removeEventListener(HORIZON_PREP_SUBMIT, show);
      window.removeEventListener("keydown", shortcut);
    };
  }, []);
  useEffect(() => {if(mounted)sessionStorage.setItem("hz-ask-open",String(open));},[mounted,open]);
  useEffect(() => {
    if (open) document.querySelector<HTMLElement>("#workspace-ask input, #workspace-ask textarea")?.focus({ preventScroll: true });
  }, [open]);
  const Icon = runtime === "horizon" ? Cpu : runtime === "models" ? Sparkles : MessagesSquare;
  return <>
    <button className="inline-flex items-center gap-2 rounded-lg border border-border-soft bg-surface px-3 py-2 text-sm" title={label}
      aria-controls="workspace-ask" aria-expanded={open} onClick={() => { if (!open) setPrep(false); setOpen(!open); }}>
      <Icon size={18} aria-hidden /> Ask
    </button>
    {mounted && createPortal(<div id="workspace-ask" hidden={!open}>
      <div hidden={runtime !== "horizon" && !prep}><AskBar /></div>
      {runtime !== "horizon" && open && !prep && <div className="workspace-conversation"><SalesforceConversation mode={runtime} /></div>}
    </div>, document.body)}
  </>;
}
