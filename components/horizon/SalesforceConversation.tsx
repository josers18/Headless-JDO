"use client";

import { dispatchHorizonAskSubmit } from "@/lib/client/horizonEvents";
import { useFollowOutput } from "./useFollowOutput";
import { effectiveModel,parseModelPreferences } from "@/lib/sectionModels";
import {MarkdownView} from "./MarkdownView";
import { observeTurn } from "@/lib/client/turnTelemetry";
import { useEffect, useState } from "react";
import type { ModelChoice } from "@/lib/salesforce/modelCatalog";

type Message = { role: "assistant" | "user"; content: string };
type Mode = "models" | "coworker";

export function SalesforceConversation({ mode }: { mode: Mode }) {
  const [models, setModels] = useState<ModelChoice[]>([]);
  const [model, setModel] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [partial,setPartial] = useState("");
  const [progress,setProgress] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [connect, setConnect] = useState(false);
  const thread = mode === "coworker" ? mode : model;
  const transcript=useFollowOutput(busy);
  const title = mode === "coworker" ? "Coworker" : "Agentforce Models API";

  useEffect(() => {
    if (mode !== "models") return;
    const controller = new AbortController();
    async function discover() {
      try {
        const res = await fetch("/api/agent/conversation", { signal: controller.signal });
        const data = await res.json();
        if (res.status === 401) setConnect(true);
        if (!res.ok) throw new Error(data.error);
        setModels(data.models);
        const prefs=decodeURIComponent(document.cookie.match(/(?:^|; )hz-models-models=([^;]*)/)?.[1] || "");
        const saved = effectiveModel(parseModelPreferences(prefs),"ask") || decodeURIComponent(document.cookie.match(/(?:^|; )hz-model=([^;]*)/)?.[1] || "");
        setModel(data.models.some((m:ModelChoice)=>m.id===saved)?saved:data.models[0]?.id ?? "");
        if (!data.models.length) setError("No enabled chat models are visible to this user.");
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Model discovery failed.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void discover();
    return () => controller.abort();
  }, [mode]);

  useEffect(() => {
    if (!thread) return;
    const controller = new AbortController();
    setLoading(true);
    setMessages([]);
    setError("");
    async function restore() {
      try {
        const res = await fetch("/api/agent/conversation?thread=" + encodeURIComponent(thread), { signal: controller.signal });
        const data = await res.json();
        if (res.status === 401) setConnect(true);
        if (!res.ok) throw new Error(data.error);
        setMessages(data.messages);
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Conversation unavailable.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void restore();
    return () => controller.abort();
  }, [thread]);

  async function submit(reset = false) {
    const question = draft.trim();
    if (busy || loading || connect || !thread || (!question && !reset)) return;
    const report = reset ? Object.assign(() => {}, {id:""}) : observeTurn(title,undefined,question);
    const meta = { type: "inference_meta", model: mode === "models" ? model : "Search Agent", backend: mode,
      endpoint:mode==="models" ? "https://api.salesforce.com/einstein/platform/v1/models/"+encodeURIComponent(model)+"/chat-generations" : "https://api.salesforce.com/einstein/ai-agent/v1" };
    report(meta);
    setPartial(""); setProgress("Connecting to Salesforce…");
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/agent/conversation", {
        method: "POST", headers: { "Content-Type": "application/json", Accept:"application/x-ndjson", "x-horizon-run":report.id },
        body: JSON.stringify({ mode, model, question, reset }),
      });
      let status = res.status, data;
      if (res.headers.get("content-type")?.includes("ndjson") && res.body) {
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        while(true) {
          const {value,done} = await reader.read(); if(done) break;
          buffer += value;
          const lines = buffer.split("\n"); buffer = lines.pop() ?? "";
          for(const line of lines) {
            if(!line) continue;
            const event = JSON.parse(line);
            if(event.type === "chunk") setPartial(previous => previous + event.text);
            if(event.type === "reset") setPartial("");
            if(event.type === "progress") setProgress(event.text);
            if(event.type === "result") {data = event.data; status = event.status;}
          }
        }
      } else data = await res.json();
      if (status === 401) setConnect(true);
      if (!data || status >= 400) throw Error(data?.error ?? "Salesforce response interrupted.");
      report({type:"run_latency",durationMs:data.durationMs,turns:1});
      if (data.usage) report({ type: "usage_meta", usage: data.usage });
      report({ type: "done" });
      if (reset) setMessages([]);
      else {
        setMessages([...messages, { role: "user", content: question }, { role: "assistant", content: data.text }]);
        setDraft("");
      }
    } catch (e) {
      report({ type: "error" });
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="salesforce-ask">
    {!connect && thread && <button type="button" className="rounded-lg border border-border-soft px-4 py-2" disabled={busy || loading}
      onClick={() => dispatchHorizonAskSubmit({title:"Prepare my morning brief",q:"Prepare my morning brief using my meetings, open tasks, and near-term opportunities. Identify my first priority and explain why."})}>Prepare my morning brief</button>}
    <div className="salesforce-transcript" ref={transcript}>{messages.map((m, i) => <article key={i} className="border-t border-border-soft py-3">
      <h2 className="mb-2 text-sm font-semibold">{m.role === "user" ? "You" : title}</h2>
      {m.role==="assistant"?<MarkdownView source={m.content}/>:<p>{m.content}</p>}
    </article>)}{busy && partial && <MarkdownView source={partial}/>}</div>
    <div role="status">{loading ? "Loading…" : busy ? progress : error}</div>
    {connect ? <a className="underline" href={"/api/agent/connect?runtime=" + mode}>Connect Salesforce</a> :
      <form className="runtime-composer" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <label className="sr-only" htmlFor="agent-question">Ask {mode === "coworker" ? "Coworker" : "the selected model"}</label>
        <input placeholder="Ask about your book…" id="agent-question" className="block w-full rounded-lg border border-border-soft bg-bg p-3"
          value={draft} maxLength={8000} disabled={busy} onChange={e => setDraft(e.target.value)} />
        <button className="rounded-lg bg-accent px-4 py-2 text-white disabled:opacity-50" disabled={busy || loading || !draft.trim() || !thread}>Send</button>
        {messages.length > 0 && <button type="button" disabled={busy || loading} className="ml-4 text-sm underline" onClick={() => void submit(true)}>New conversation</button>}
      </form>}
  </section>;
}
