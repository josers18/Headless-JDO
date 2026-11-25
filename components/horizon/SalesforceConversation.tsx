"use client";

import {BriefRichText} from "./BriefRichText";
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
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [connect, setConnect] = useState(false);
  const thread = mode === "coworker" ? mode : model;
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
        const saved = decodeURIComponent(document.cookie.match(/(?:^|; )hz-model=([^;]*)/)?.[1] || "");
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

  async function submit(reset = false, brief = false) {
    const question = brief ? "Prepare my morning brief using my meetings, open tasks, and near-term opportunities. Identify my first priority and explain why." : draft.trim();
    if (busy || loading || connect || !thread || (!question && !reset)) return;
    const report = reset ? () => {} : observeTurn(title);
    const meta = { type: "inference_meta", model: mode === "models" ? model : undefined, backend: mode === "coworker" ? "Search Agent" : title };
    report(meta);
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/agent/conversation", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, model, question, reset, brief }),
      });
      const data = await res.json();
      if (res.status === 401) setConnect(true);
      if (!res.ok) throw new Error(data.error);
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

  return <section className="mx-auto max-w-3xl space-y-6 py-10">
    <h1 className="font-display text-4xl text-text">{title}</h1>
    {mode === "models" && models.length > 0 && <label className="block text-sm">Model
      <select className="ml-3 rounded border border-border-soft bg-bg p-2" value={model} disabled={busy}
        onChange={e => { document.cookie="hz-model="+encodeURIComponent(e.target.value)+"; Path=/; SameSite=Lax; Max-Age=2592000";setModel(e.target.value); setDraft("");location.reload(); }}>{models.map(m => <option value={m.id} key={m.id}>{m.label}</option>)}</select>
    </label>}
    {mode === "coworker" && <p className="text-sm text-muted">Search Agent</p>}
    {!connect && thread && <button type="button" className="rounded-lg border border-border-soft px-4 py-2" disabled={busy || loading}
      onClick={() => void submit(false, true)}>Prepare my morning brief</button>}
    {messages.map((m, i) => <article key={i} className="border-t border-border-soft py-3">
      <h2 className="mb-2 text-sm font-semibold">{m.role === "user" ? "You" : title}</h2>
      <p className="whitespace-pre-wrap">{m.role==="assistant"?<BriefRichText text={m.content} probeCoListedNames/>:m.content}</p>
    </article>)}
    <div role="status">{loading ? "Loading…" : busy ? "Waiting for Salesforce…" : error}</div>
    {connect ? <a className="underline" href={"/api/agent/connect?runtime=" + mode}>Connect Salesforce</a> :
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <label htmlFor="agent-question">Ask {mode === "coworker" ? "Coworker" : "the selected model"}</label>
        <textarea id="agent-question" className="block w-full rounded-lg border border-border-soft bg-bg p-3"
          value={draft} maxLength={8000} disabled={busy} onChange={e => setDraft(e.target.value)} rows={3} />
        <button className="rounded-lg bg-accent px-4 py-2 text-white disabled:opacity-50" disabled={busy || loading || !draft.trim() || !thread}>Send</button>
        {messages.length > 0 && <button type="button" disabled={busy || loading} className="ml-4 text-sm underline" onClick={() => void submit(true)}>New conversation</button>}
      </form>}
  </section>;
}
