"use client";
import { ASK_THREADS_CHANGED } from "./askDataEvents";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { AskDataBar, type AskDataBarRef } from "./AskDataBar";
import { AskDataTrace } from "./AskDataTrace";
import { StarterPrompts } from "./StarterPrompts";
import { MarkdownView } from "@/components/horizon/MarkdownView";
import { stripThinkTagsSync } from "@/lib/analyze/sanitize";
import {
  useAskDataStream,
  type AskDataTraceStep,
} from "@/lib/client/useAskDataStream";
import { useFollowUpsBus } from "./followUpsBus";
import { useSessionUsage } from "@/components/horizon/SessionUsageProvider";
import type { IterationUsage } from "@/components/horizon/ReasoningTrail";
import {
  ASK_DATA_FOLLOW_UP_PICK_EVENT,
  type AskDataFollowUpPickDetail,
} from "./askDataEvents";

type MessageBlock = {
  type: string;
  [key: string]: unknown;
};

type PersistedMessage = {
  id: string;
  role: "user" | "assistant" | "tool" | "system";
  content: MessageBlock[];
  created_at: string;
};

type LoadedState =
  | { kind: "loading" }
  | { kind: "ready"; messages: PersistedMessage[] }
  | { kind: "error"; message: string };

export function Conversation({
  threadId,
  initialTitle,
}: {
  threadId: string;
  initialTitle: string;
}) {
  const router = useRouter();
  const [loaded, setLoaded] = useState<LoadedState>({ kind: "loading" });
  const [title, setTitle] = useState(initialTitle);
  const manager = useRef<HTMLDialogElement>(null);
  const [newName,setNewName] = useState("");
  const [manageError,setManageError] = useState("");
  const [saving,setSaving] = useState(false);
  async function changeThread(remove=false) {
    if(saving || (remove && !window.confirm("Delete this thread and its messages?"))) return;
    setSaving(true);
    try {
      const response=await fetch("/api/ask-threads/"+encodeURIComponent(threadId),remove ? {method:"DELETE"} : {
        method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({title:newName.trim()})
      });
      if (!response.ok) throw Error("Thread change failed ("+response.status+").");
      window.dispatchEvent(new Event(ASK_THREADS_CHANGED));
      manager.current?.close();
      if(remove) router.push("/ask"); else setTitle(newName.trim());
    } catch(e) {setManageError(e instanceof Error ? e.message : "Could not update thread.");}
    finally {setSaving(false)}
  }
  const barRef = useRef<AskDataBarRef | null>(null);
  const stream = useAskDataStream();
  const followUpsBus = useFollowUpsBus();
  const { refresh: refreshUsage } = useSessionUsage();
  const transcript = useRef<HTMLElement>(null);
  const [pendingQuestion, setPendingQuestion] = useState("");

  const loadMessages = useCallback(async () => {
    try {
      const res = await fetch(`/api/ask-threads/${threadId}/messages`, {
        cache: "no-store",
      });
      if (!res.ok) {
        setLoaded({
          kind: "error",
          message: `Couldn't load messages (${res.status})`,
        });
        return;
      }
      const data = (await res.json()) as {
        thread?: { title: string };
        messages: PersistedMessage[];
      };
      if (data.thread?.title) setTitle(data.thread.title);
      setLoaded({ kind: "ready", messages: data.messages ?? [] });
    } catch (e) {
      setLoaded({
        kind: "error",
        message: e instanceof Error ? e.message : "Load failed",
      });
    }
  }, [threadId]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  // Carry-over from /ask entry state: the banker typed the first question
  // there, the entry container created a thread and dropped the question
  // into sessionStorage. Pick it up, clear the key, and submit once the
  // initial load finishes.
  useEffect(() => {
    if (loaded.kind !== "ready") return;
    if (loaded.messages.length > 0) return; // already has history
    if (stream.state !== "idle") return;
    let pending: string | null = null;
    try {
      pending = sessionStorage.getItem(`ask-data:pending:${threadId}`);
      if (pending) sessionStorage.removeItem(`ask-data:pending:${threadId}`);
    } catch {
      /* ignore */
    }
    if (pending) {
      setPendingQuestion(pending);
      void stream.submit(threadId, pending);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, threadId]);

  // Push follow-ups into the right rail whenever a turn produces them.
  useEffect(() => {
    followUpsBus.set(stream.followUps);
  }, [stream.followUps, followUpsBus]);

  // Clear follow-ups when leaving the thread (unmount).
  useEffect(() => {
    return () => followUpsBus.clear();
  }, [followUpsBus]);

  // When the server responds with a generated title, reflect it + let the
  // sidebar refresh by bumping the router — lightweight way to update
  // the ThreadList without adding a cross-component event bus here.
  useEffect(() => {
    if (stream.threadTitle) {
      setTitle(stream.threadTitle);
      window.dispatchEvent(new Event(ASK_THREADS_CHANGED));
    }
  }, [stream.threadTitle, router]);

  // Auto-scroll to the bottom as tokens stream.
  useEffect(() => {
    const node = transcript.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [stream.narrative, stream.trace.length, loaded, pendingQuestion]);

  // Reload messages from the server once the assistant is persisted so
  // the thread view reflects the DB rather than relying on the streamed
  // deltas forever.
  useEffect(() => {
    if (stream.state === "done" || stream.state === "error") {
      void loadMessages();
      // Reconcile the token-spend panel — this turn's row was written
      // server-side; pull the fresh session total so the dock updates
      // without waiting for a window-focus event.
      refreshUsage();
    }
  }, [stream.state, loadMessages, refreshUsage]);

  async function handleSubmit(question: string) {
    setPendingQuestion(question);
    await stream.submit(threadId, question);
  }

  // Listen for follow-up pill clicks from ContextRail. Pre-fill the bar
  // so the banker can review/edit before submitting rather than firing
  // immediately — less surprising behavior.
  useEffect(() => {
    function onPick(e: Event) {
      const detail = (e as CustomEvent<AskDataFollowUpPickDetail>).detail;
      if (!detail?.suggestion) return;
      barRef.current?.setValue(detail.suggestion);
    }
    window.addEventListener(ASK_DATA_FOLLOW_UP_PICK_EVENT, onPick);
    return () =>
      window.removeEventListener(ASK_DATA_FOLLOW_UP_PICK_EVENT, onPick);
  }, []);

  const isStreaming = stream.state === "streaming";

  return (
    <>
      <div className="head"><h2>{title}</h2><button onClick={()=>{setNewName(title);setManageError("");manager.current?.showModal()}}>Manage thread</button></div>
      <dialog ref={manager} aria-label="Manage thread"><div className="drawerhead"><small>Saved thread</small><button className="drawer-x" aria-label="Close" onClick={()=>manager.current?.close()}>×</button></div>
        <h2>Manage thread</h2><label className="field">Thread name<input value={newName} maxLength={120} onChange={e=>setNewName(e.target.value)}/></label>
        <div className="actions"><button className="primary" disabled={saving || !newName.trim()} onClick={()=>void changeThread()}>Save name</button><button disabled={saving} onClick={()=>void changeThread(true)}>Delete thread</button></div>
        {manageError && <p role="alert">{manageError}</p>}
      </dialog>
      {loaded.kind === "ready" && loaded.messages.length === 0 && !pendingQuestion && (
        <StarterPrompts onPick={prompt => barRef.current?.setValue(prompt)} />
      )}
      <section className="thread-messages" ref={transcript} aria-label="Conversation messages">
        {loaded.kind === "loading" && (
          <div className="text-[13px] text-text-muted">Loading…</div>
        )}
        {loaded.kind === "error" && (
          <div className="text-[13px] text-danger/90">{loaded.message}</div>
        )}
        {loaded.kind === "ready" &&
          loaded.messages.map((m) => (
            <MessageRow key={m.id} message={m} />
          ))}

        {pendingQuestion && !(loaded.kind === "ready" && loaded.messages.some(m => m.id === stream.userMessageId)) && <p className="question-bubble">{pendingQuestion}</p>}
        {isStreaming && (
          <LiveAssistantTurn
            narrative={stream.narrative}
            trace={stream.trace}
            iterationUsage={stream.iterationUsage}
          />
        )}

        {stream.state === "error" && stream.error && (
          <div className="rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-[13px] text-danger/90">
            {stream.error}
          </div>
        )}


      </section>

      <AskDataBar
        clearOnSubmit
        innerRef={barRef}
        placeholder={
          isStreaming ? "Thinking…" : "Continue this thread… (⌘K)"
        }
        disabled={isStreaming || loaded.kind !== "ready"}
        onSubmit={handleSubmit}
      />
    </>
  );
}

function MessageRow({ message }: { message: PersistedMessage }) {
  const text = flattenText(message.content);
  if (!text && message.role !== "assistant") return null;

  if (message.role === "user") {
    return (
      <p className="question-bubble">{text}</p>
    );
  }

  const toolBlocks = message.content.filter(
    (b) => b.type === "tool_use" || b.type === "tool_result"
  );

  // Strip any persisted `<think>…</think>` blocks from older threads
  // written before the streaming sanitizer landed. Tags from a live
  // turn are already stripped server-side.
  const cleanText = stripThinkTagsSync(text);

  return (
    <article className="answer-bubble">
      {cleanText && (
        <div className="max-w-full text-[14px] leading-relaxed text-text">
          <MarkdownView source={cleanText} />
        </div>
      )}
      {toolBlocks.length > 0 && (
        <div className="mt-3">
          <AskDataTrace
            steps={toolBlocksToTrace(toolBlocks)}
            defaultOpen={false}
          />
        </div>
      )}
    </article>
  );
}

function LiveAssistantTurn({
  narrative,
  trace,
  iterationUsage,
}: {
  narrative: string;
  trace: AskDataTraceStep[];
  iterationUsage: IterationUsage[];
}) {
  return (
    <div className="answer-bubble">
      {(trace.length > 0 || iterationUsage.length > 0) && (
        <div className="mb-3">
          <AskDataTrace
            steps={trace}
            iterationUsage={iterationUsage}
            defaultOpen={false}
          />
        </div>
      )}
      <div className="max-w-full text-[14px] leading-relaxed text-text">
        <MarkdownView source={narrative} />
        <span
          className={cn(
            "ml-0.5 inline-block h-[14px] w-[2px] translate-y-[2px] animate-pulse bg-accent"
          )}
        />
      </div>
    </div>
  );
}

// ─── helpers ─────────────────────────────────────────────────────────────

function flattenText(blocks: MessageBlock[]): string {
  const parts: string[] = [];
  for (const b of blocks) {
    if (b && b.type === "text" && typeof b.text === "string") {
      parts.push(b.text as string);
    }
  }
  return parts.join("\n").trim();
}

function toolBlocksToTrace(blocks: MessageBlock[]): AskDataTraceStep[] {
  // Pair use+result blocks by tool_use_id ordering.
  const uses = new Map<string, MessageBlock>();
  const results = new Map<string, MessageBlock>();
  for (const b of blocks) {
    if (b.type === "tool_use" && typeof b.id === "string") uses.set(b.id, b);
    if (b.type === "tool_result" && typeof b.tool_use_id === "string")
      results.set(b.tool_use_id as string, b);
  }
  const out: AskDataTraceStep[] = [];
  for (const [id, use] of uses) {
    const result = results.get(id);
    const name = (use.name as string) ?? "unknown";
    const input = use.input ?? {};
    out.push({
      callId: id,
      name,
      input,
      status: result
        ? (result.is_error ? "error" : "done")
        : "running",
      preview:
        result && typeof result.content === "string"
          ? (result.content as string).slice(0, 200)
          : undefined,
    });
  }
  return out;
}
