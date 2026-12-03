"use client";
import { submitDraftAction } from "@/lib/client/submitDraftAction";
import { useState } from "react";
import { Check, Loader2, Mail, Pencil, Phone, ListTodo } from "lucide-react";
import { cn } from "@/lib/utils";
import { stripDraftDisplayNoise } from "@/lib/client/stripSalesforceIds";
import type { DraftAction } from "@/types/horizon";

export function useInlineActions(){
  const [actionStatus,setActionStatus]=useState<Record<string,InlineActionStatus>>({});
  async function approveAction(d: DraftAction) {
    setActionStatus((s) => ({ ...s, [d.id]: { kind: "executing" } }));
    try {
      const res = await submitDraftAction(d);
      if (!res) {setActionStatus(s => ({...s,[d.id]:{kind:"idle"}}));return;}
      const json = (await res.json().catch(() => null)) as {
        result?: string;
        error?: string;
      } | null;
      if (!res.ok) {
        setActionStatus((s) => ({
          ...s,
          [d.id]: {
            kind: "error",
            message: json?.error ?? `Execute failed (${res.status})`,
          },
        }));
        return;
      }
      setActionStatus((s) => ({
        ...s,
        [d.id]: { kind: "done", recordId: extractRecordId(json?.result ?? "") },
      }));
    } catch (e) {
      setActionStatus((s) => ({
        ...s,
        [d.id]: {
          kind: "error",
          message: e instanceof Error ? e.message : String(e),
        },
      }));
    }
  }

  function dismissAction(d: DraftAction) {
    setActionStatus((s) => ({ ...s, [d.id]: { kind: "dismissed" } }));
  }

  return {actionStatus,setActionStatus,approveAction,dismissAction};
}

type InlineActionStatus =
  | { kind: "idle" }
  | { kind: "executing" }
  | { kind: "done"; recordId?: string }
  | { kind: "dismissed" }
  | { kind: "error"; message: string };

export function InlineActions({
  actions,
  status,
  onApprove,
  onDismiss,
}: {
  actions: DraftAction[];
  status: Record<string, InlineActionStatus>;
  onApprove: (d: DraftAction) => void;
  onDismiss: (d: DraftAction) => void;
}) {
  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.18em] text-text-muted">
        <span className="inline-block h-[5px] w-[5px] rounded-full bg-accent/80" />
        Drafted actions · {actions.length}
      </div>
      <ul className="space-y-2">
        {actions.map((a) => {
          const st = status[a.id] ?? { kind: "idle" as const };
          if (st.kind === "dismissed") return null;
          return (
            <li
              key={a.id}
              className={cn(
                "group relative flex items-start gap-3 overflow-visible rounded-lg border border-border-soft bg-surface2/60 px-3 py-2.5 transition",
                st.kind === "done" &&
                  "border-emerald-400/40 bg-emerald-400/5",
                st.kind === "error" &&
                  "border-danger/40 bg-danger/5"
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md",
                  a.kind === "email" && "bg-accent/15 text-accent",
                  a.kind === "call" && "bg-accent-2/15 text-accent-2",
                  a.kind === "update" && "bg-accent-warm/15 text-accent-warm",
                  a.kind === "task" && "bg-emerald-400/15 text-emerald-300"
                )}
                aria-hidden
              >
                <KindIcon kind={a.kind} />
              </span>
              <div
                className="min-w-0 flex-1"
                data-target-object={a.target_object}
                data-target-id={a.target_id}
              >
                <div className="flex items-center gap-2">
                  <span className="text-[13.5px] font-medium text-text">
                    {a.title}
                  </span>
                  <span className="text-[10px] uppercase tracking-[0.14em] text-text-muted">
                    {a.kind}
                  </span>
                </div>
                {a.body && (
                  <p className="mt-1 line-clamp-2 text-[12.5px] leading-snug text-text-muted">
                    {stripDraftDisplayNoise(a.body)}
                  </p>
                )}
                {st.kind === "error" && (
                  <p className="mt-1 text-[11.5px] text-danger/90">
                    {st.message}
                  </p>
                )}
                {st.kind === "done" && (
                  <p
                    className="mt-1 text-[11.5px] text-emerald-300/90"
                    data-sf-record-id={st.recordId ?? undefined}
                  >
                    Sent to Salesforce
                  </p>
                )}
              </div>
              {st.kind === "idle" && (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onApprove(a)}
                    className="relative overflow-hidden rounded-md bg-accent-sheen px-2.5 py-1 text-[11.5px] font-medium text-bg shadow-glow transition hover:brightness-110"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismiss(a)}
                    className="rounded-md px-2 py-1 text-[11.5px] text-text-muted transition hover:bg-surface hover:text-text"
                  >
                    Dismiss
                  </button>
                </div>
              )}
              {st.kind === "executing" && (
                <div className="flex shrink-0 items-center gap-1.5 text-[11.5px] text-text-muted">
                  <Loader2 size={12} className="animate-spin" />
                  Sending
                </div>
              )}
              {st.kind === "done" && (
                <div className="flex shrink-0 items-center gap-1.5 text-[11.5px] text-emerald-300/90">
                  <Check size={14} />
                  Done
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function KindIcon({ kind }: { kind: DraftAction["kind"] }) {
  if (kind === "email") return <Mail size={13} />;
  if (kind === "call") return <Phone size={13} />;
  if (kind === "update") return <Pencil size={13} />;
  return <ListTodo size={13} />;
}

// /api/actions returns a free-form string (usually `{"status":"ok","id":"..."}`
// but sometimes just prose). Extract a likely Salesforce Id if present.
function extractRecordId(text: string): string | undefined {
  const m = text.match(/"id"\s*:\s*"([a-zA-Z0-9]{15,18})"/);
  if (m && m[1]) return m[1];
  const bare = text.match(/\b([a-zA-Z0-9]{15,18})\b/);
  return bare && bare[1] ? bare[1] : undefined;
}
