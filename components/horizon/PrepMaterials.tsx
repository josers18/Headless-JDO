"use client";
import { useEffect, useRef, useState } from "react";
import type { PrepMaterial } from "@/lib/salesforce/prepMaterials";

type Channel = {id: string; name: string};

export function PrepMaterials({ clientName, selected, onSelect }: { clientName?: string; selected: PrepMaterial | null; onSelect: (value: PrepMaterial | null) => void }) {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [channelPage, setChannelPage] = useState(0);
  const [moreChannels, setMoreChannels] = useState(false);
  const [curated, setCurated] = useState<boolean | null>(null);
  const [channelId, setChannelId] = useState("");
  const [draft, setDraft] = useState<{subject: string; body: string} | null>(null);
  const [topic, setTopic] = useState("");
  const [materials, setMaterials] = useState<PrepMaterial[]>([]);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(0);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function request(work: (signal: AbortSignal) => Promise<void>) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setMessage("");
    try { await work(controller.signal); }
    catch { if (!controller.signal.aborted) setMessage("Published materials could not be retrieved. Try again."); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }

  function resetResults() {
    setMaterials([]);
    setPage(0);
    setMore(false);
    setMessage("");
    setDraft(null);
    onSelect(null);
  }

  function loadChannels(next: number) {
    return request(async signal => {
      const response = await fetch("/api/prep/materials?page=" + next, { signal, cache: "no-store" });
      if (!response.ok) throw Error();
      const result: {curated: boolean; channels: Channel[]; more: boolean} = await response.json();
      if (signal.aborted) return;
      setCurated(result.curated);
      setChannels(previous => next ? [...previous, ...result.channels] : result.channels);
      setMoreChannels(result.more);
      setChannelPage(next);
      if (!result.curated && !result.channels.length) setMessage("No published channels are available to you.");
    });
  }

  function search(next: number) {
    if (!next) resetResults();
    return request(async signal => {
      const response = await fetch("/api/prep/materials", { method: "POST", signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic: topic.trim(), channelId: channelId || undefined, page: next }) });
      if (!response.ok) throw Error();
      const result: { materials: PrepMaterial[]; more: boolean } = await response.json();
      if (signal.aborted) return;
      setPage(next);
      setMore(result.more);
      setMaterials(previous => [...new Map([...(next ? previous : []), ...result.materials].map(item => [item.url, item])).values()]);
      if (!result.materials.length) setMessage(result.more ? "No article with an excerpt on this page." : next ? "No additional articles matched." : "No published article matched this topic.");
    });
  }

  return <section>
    {curated === null ? <button type="button" className="chip" onClick={() => void loadChannels(0)} disabled={loading}>
      {loading ? "Loading channels…" : "Find published materials"}</button> : <form onSubmit={event => {event.preventDefault(); void search(0);}}>
      <h3>{curated ? "Approved materials" : "Published materials"}</h3>
      {!curated && <div><label>CMS channel <select value={channelId} disabled={loading} onChange={e => {resetResults(); setChannelId(e.target.value);}}>
        <option value="">Select a channel</option>{channels.map(ch => <option key={ch.id} value={ch.id}>{ch.name}</option>)}</select></label>
        {moreChannels && <button type="button" className="chip" disabled={loading} onClick={() => void loadChannels(channelPage + 1)}>More channels</button>}</div>}
      <label>Topic<input className="ml-2 rounded border bg-transparent px-2 py-1" value={topic} disabled={loading}
        onChange={e => {resetResults(); setTopic(e.target.value);}} maxLength={160} placeholder="e.g. retirement"/></label>
      <button className="chip ml-2" disabled={!topic.trim() || loading || (!curated && !channelId)}>{loading ? "Loading…" : "Search"}</button>
    </form>}
    <div aria-live="polite">{message && <p>{message}</p>}
      {materials.map(item => <article key={item.url}><a href={item.url} target="_blank" rel="noreferrer" className="underline">{item.title}</a><p>{item.excerpt}</p><label><input type="checkbox" checked={selected?.url === item.url}
        onChange={event => {setDraft(null); onSelect(event.target.checked ? item : null);}}/> Attach this excerpt to call prep</label></article>)}
    </div>
    {selected && <section aria-label="Attached prep source">
      <h4>Attached to call prep</h4>
      <a href={selected.url} className="underline" target="_blank" rel="noreferrer">{selected.title}</a>
      <p>{selected.excerpt}</p>
      <button type="button" className="chip" onClick={() => setDraft({
        subject: selected.title, body: [clientName ? "Hi " + clientName + "," : "Hi,",
          "I thought this resource might be useful for our conversation.", selected.title, selected.excerpt,
          selected.publicUrl].filter(Boolean).join("\n\n"),
      })} disabled={!!draft}>Draft email with this excerpt</button>
      {draft && <div className="mt-3 space-y-2">
        <label className="block">Email subject<input className="block w-full rounded border bg-transparent p-2" value={draft.subject}
          onChange={event => setDraft({...draft,subject:event.target.value})}/></label>
        <label className="block">Email draft<textarea className="block w-full rounded border bg-transparent p-2" rows={8} value={draft.body}
          onChange={event => setDraft({...draft,body:event.target.value})}/></label>
      </div>}
    </section>}
    {more && <button type="button" className="chip" disabled={loading} onClick={() => void search(page + 1)}>More results</button>}
  </section>;
}
