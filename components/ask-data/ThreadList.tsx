"use client";
import { StudyGlyph } from "@/components/horizon/StudyGlyph";
import { ASK_THREADS_CHANGED } from "./askDataEvents";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { RefreshCw, Trash2 } from "lucide-react";
import { groupThreadsByRecency, type ThreadLike } from "@/lib/ask/threadGroups";

type FetchState =
  | { kind: "loading" }
  | { kind: "ready"; threads: ThreadLike[] }
  | { kind: "error"; message: string }
  | { kind: "unauth" }
  | { kind: "unconfigured" };

export function ThreadList({ onSelect }: { onSelect?: () => void } = {}) {
  const router = useRouter();
  const params = useParams();
  const activeThreadId =
    typeof params?.threadId === "string" ? params.threadId : null;

  const [state, setState] = useState<FetchState>({ kind: "loading" });

  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  async function deleteThread(thread: ThreadLike) {
    if (deleting || !window.confirm('Delete “' + thread.title + '” and its messages?')) return;
    setDeleting(thread.id);
    setDeleteError("");
    try {
      const response = await fetch("/api/ask-threads/" + encodeURIComponent(thread.id), { method: "DELETE" });
      if (!response.ok && response.status !== 404) throw Error();
      setState(current => current.kind === "ready" ? { ...current, threads: current.threads.filter(t => t.id !== thread.id) } : current);
      if (thread.id === activeThreadId) { router.replace("/ask"); onSelect?.(); }
      window.dispatchEvent(new Event(ASK_THREADS_CHANGED));
    } catch { setDeleteError("Couldn’t delete the thread. Please try again."); }
    finally { setDeleting(null); }
  }

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ask-threads", { cache: "no-store" });
      if (res.status === 401) {
        setState({ kind: "unauth" });
        return;
      }
      if (!res.ok) {
        setState({ kind: "error", message: `Conversations unavailable (${res.status})` });
        return;
      }
      const data = (await res.json()) as {
        threads: ThreadLike[];
        db?: string;
      };
      // The API returns 200 with db:"unconfigured" when DATABASE_URL is
      // missing. We split that out from the normal "ready" state so the
      // UI can tell the user why their threads aren't there.
      if (data.db === "unconfigured") {
        setState({ kind: "unconfigured" });
        return;
      }
      setState({ kind: "ready", threads: data.threads ?? [] });
    } catch (e) {
      setState({
        kind: "error",
        message: e instanceof Error ? e.message : "Load failed",
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const refresh=()=>void load();
    window.addEventListener(ASK_THREADS_CHANGED,refresh);
    return ()=>window.removeEventListener(ASK_THREADS_CHANGED,refresh);
  },[load]);

  const groups = useMemo(
    () => (state.kind === "ready" ? groupThreadsByRecency(state.threads) : []),
    [state]
  );

  async function createThread() {
    try {
      const res = await fetch("/api/ask-threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "New conversation" }),
      });
      if (res.status === 503) {
        // Graceful: sidebar already communicates the "unconfigured"
        // state; reloading ensures it shows.
        await load();
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as { thread: ThreadLike };
      router.push(`/ask/${data.thread.id}`);
      onSelect?.();
      await load();
    } catch {
      /* surfaced via sidebar refresh */
    }
  }

  return (
    <div>
      <div className="head"><h3><StudyGlyph kind="ask"/>Saved threads</h3><button type="button" onClick={createThread}>New thread</button></div>
      {deleteError && <p role="alert">{deleteError}</p>}
      {state.kind === "loading" && (
        <div className="px-4 text-[12px] text-text-muted">Loading…</div>
      )}
      {state.kind === "error" && (
        <div className="flex flex-col items-start gap-2 px-4">
          <p className="text-[12px] text-danger/90">{state.message}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="flex items-center gap-1.5 rounded-md border border-border-soft px-2 py-1 text-[11px] text-text-muted transition hover:border-accent/50 hover:text-text"
          >
            <RefreshCw size={11} />
            Retry
          </button>
        </div>
      )}
      {state.kind === "unconfigured" && (
        <div className="px-4 text-[12px] text-text-muted">
          Conversation history disabled — DATABASE_URL is not configured
          in this environment.
        </div>
      )}
      {state.kind === "unauth" && (
        <div className="px-4 text-[12px] text-text-muted">
          Sign in to see your conversations.
        </div>
      )}
      {state.kind === "ready" && groups.length === 0 && (
        <div className="px-4 text-[12px] text-text-muted">
          No past conversations yet.
        </div>
      )}

      {state.kind === "ready" &&
        <div className="items">{groups.flatMap(group=>group.threads).map(t=>
          <div className={t.id===activeThreadId ? "thread-item selected" : "thread-item"} key={t.id}>
            <span>{t.title}</span><Link href={`/ask/${t.id}`} aria-label={`Open ${t.title}`} onClick={()=>onSelect?.()}>Open</Link>
            <button type="button" className="thread-trash" disabled={!!deleting} aria-label={`Delete ${t.title}`} title="Delete thread" onClick={() => void deleteThread(t)}><Trash2 size={16} /></button>
          </div>
        )}</div>}
    </div>
  );
}
