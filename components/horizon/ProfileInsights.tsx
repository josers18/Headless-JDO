"use client";
import { useEffect, useRef, useState } from "react";
import type { ProfileSource } from "@/lib/salesforce/profileInsights";

export function ProfileInsights({id}:{id:string}) {
  const [sources,setSources] = useState<ProfileSource[]>([]);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function load() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/client/"+encodeURIComponent(id)+"/insights",{
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(22000)]),cache:"no-store",
      });
      if (!response.ok) throw Error(response.status===401 ? "Sign in again to check these sources." : "The source lookup failed.");
      const result: ProfileSource[] = await response.json();
      if (!controller.signal.aborted) {
        setSources(result);
        if (!result.length) setError("This Salesforce account is unavailable.");
      }
    } catch(e) {
      if (!controller.signal.aborted) setError(e instanceof Error && e.name==="TimeoutError" ? "The source lookup timed out." : e instanceof Error ? e.message : "The lookup failed.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      active.current=null;
    }
  }
  return <div className="profile-insights" aria-live="polite">
    {loading && <p role="status">Checking Data 360, completed activities, and closed opportunities…</p>}
    {sources.map(source=><section key={source.title}><h4>{source.title}</h4>
      {source.items.length ? <ul>{source.items.map((item,i)=><li key={i}>{item}</li>)}</ul> : <p>{source.error || "No matching records."}</p>}
    </section>)}
    {error && <p>{error}</p>}
    {!loading && (!sources.length || sources.some(source=>source.error)) && <button type="button" onClick={load}>{error || sources.length ? "Retry source lookup" : "Explore additional sources"}</button>}
  </div>;
}
