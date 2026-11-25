"use client";

import { StudyGlyph } from "@/components/horizon/StudyGlyph";
import { useEffect, useMemo, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { RefreshCw, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SemanticModelSummary } from "@/lib/analyze/types";

type FetchState =
  | { kind: "loading" }
  | { kind: "ready"; models: SemanticModelSummary[] }
  | { kind: "error"; message: string }
  | { kind: "unauth" };

export function ModelList({ onSelect }: { onSelect?: () => void } = {}) {
  const params = useParams();
  const activeId =
    typeof params?.modelId === "string" ? params.modelId : null;

  const [state, setState] = useState<FetchState>({ kind: "loading" });
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/analyze-models", { cache: "no-store" });
      if (res.status === 401) {
        setState({ kind: "unauth" });
        return;
      }
      if (!res.ok) {
        setState({
          kind: "error",
          message: `Models unavailable (${res.status})`,
        });
        return;
      }
      const data = (await res.json()) as { models: SemanticModelSummary[] };
      setState({ kind: "ready", models: data.models ?? [] });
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

  const filtered = useMemo(() => {
    if (state.kind !== "ready") return [];
    const q = query.trim().toLowerCase();
    if (!q) return state.models;
    return state.models.filter((m) => {
      const hay = `${m.label} ${m.apiName} ${m.description ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [state, query]);

  return (
    <div><h3><StudyGlyph kind="database"/>Semantic models</h3>
      <input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search semantic models" aria-label="Search semantic models"/>
      {state.kind === "loading" && (
        <div className="px-4 text-[12px] text-text-muted">Loading models…</div>
      )}

      {state.kind === "unauth" && (
        <div className="px-4 text-[12px] text-text-muted">
          Sign in to see available semantic models.
        </div>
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

      {state.kind === "ready" && state.models.length === 0 && (
        <div className="px-4 text-[12px] text-text-muted">
          No semantic models available in this org.
        </div>
      )}

      {state.kind === "ready" && state.models.length > 0 && (
        <>
          <small>
            {filtered.length === state.models.length
              ? `${state.models.length} models`
              : `${filtered.length} of ${state.models.length}`}
          </small>
          <ul className="items">
            {filtered.map((m) => {
              const active = m.id === activeId;
              return (
                <li key={m.id}>
                  {/* Hard-navigate for consistency with the rail — each
                      model selection is a URL change, which we want to
                      feel instant even if an analyze turn is running. */}
                  <a
                    data-study-model href={`/analyze/${m.id}`}
                    onClick={() => onSelect?.()}
                    className={active ? "item selected" : "item"}
                    title={m.description || m.label}
                    aria-current={active ? "page" : undefined}
                  >
                    <StudyGlyph kind={/deposit|balance|account/i.test(m.label)?"deposit":/service|case/i.test(m.label)?"case":"pipeline"}/>{m.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
