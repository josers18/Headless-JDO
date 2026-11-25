"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  Loader2,
  Mail,
  MoreHorizontal,
  Phone,
  Pencil,
  ListTodo,
  X,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { stripDraftDisplayNoise } from "@/lib/client/stripSalesforceIds";
import { tryParseJson } from "@/lib/client/jsonStream";
import type { DraftAction } from "@/types/horizon";
import {
  inferSalesforceObjectFromId,
  lightningRecordViewUrl,
} from "@/lib/salesforce/recordLink";
import { BriefRichText } from "./BriefRichText";
import { useSfInstanceUrl } from "./SfInstanceProvider";
import { dispatchAction } from "@/lib/client/actions/registry";

export interface StreamedDraft extends DraftAction {
  rationale?: string;
}

export type DraftCardStatus =
  | { kind: "idle" }
  | { kind: "executing" }
  | { kind: "done"; recordId?: string; message?: string }
  | { kind: "dismissed" }
  | { kind: "error"; message: string };

export function extractRecordIdFromActionResult(text: string): string | undefined {
  const parsed = tryParseJson<{ id?: string }>(text);
  if (parsed?.id && typeof parsed.id === "string") return parsed.id;
  const m = text.match(/"id"\s*:\s*"([a-zA-Z0-9]{15,18})"/);
  if (m?.[1]) return m[1];
  const bare = text.match(/\b([a-zA-Z0-9]{15,18})\b/);
  return bare?.[1];
}

/**
 * FINAL-2 — two visible actions + overflow (Dismiss, Approve + ⋯).
 * "Prep me" moved into the overflow menu so Approve & execute is
 * visually unambiguous as the primary decision. Earlier I-5 layout
 * showed three visible buttons plus overflow; four interactive
 * elements across one row read as indecision on camera.
 */
function DraftIdleActions({
  draft,
  onApprove,
  onDismiss,
  onOverflowOpenChange,
}: {
  draft: StreamedDraft;
  onApprove: () => void;
  onDismiss: () => void;
  /** Elevates the card z-index while open so the menu isn’t covered by the next draft row. */
  onOverflowOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onOverflowOpenChange?.(open);
  }, [open, onOverflowOpenChange]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={onDismiss}
        className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-md border border-border-soft px-3 py-1.5 text-[12px] text-text-muted transition hover:border-border hover:text-text md:min-h-0 md:min-w-0"
      >
        <X size={12} />
        <span className="hidden sm:inline">Dismiss</span>
      </button>
      <button
        type="button"
        onClick={onApprove}
        className="group/approve relative flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 overflow-hidden rounded-md bg-accent-sheen px-3.5 py-1.5 text-[12px] font-medium text-bg shadow-glow transition hover:shadow-glow-2 md:min-h-0 md:min-w-0"
      >
        <Check size={12} strokeWidth={2.6} />
        <span className="hidden sm:inline">Approve & execute</span>
        <span className="sheen-overlay" aria-hidden />
      </button>

      <div className="relative" ref={wrapRef}>
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="inline-flex size-10 items-center justify-center rounded-md border border-border-soft text-text-muted transition hover:border-border hover:text-text md:size-9"
          title="More actions"
        >
          <MoreHorizontal size={16} />
        </button>
        {open && (
          <div
            role="menu"
            className="absolute right-0 top-[calc(100%+6px)] z-[200] w-[220px] overflow-hidden rounded-xl border border-border bg-surface shadow-[0_24px_60px_-30px_rgba(0,0,0,0.6)]"
          >
            {draft.target_id && (
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[12px] text-text transition hover:bg-surface2"
                onClick={() => {
                  setOpen(false);
                  void dispatchAction({
                    kind: "prep",
                    label: "Prep me",
                    clientId: draft.target_id!,
                  });
                }}
              >
                <Sparkles size={12} className="text-accent-2/80" />
                Prep me
              </button>
            )}
            {draft.kind === "task" && draft.target_id && (
              <button
                type="button"
                role="menuitem"
                className="flex w-full px-3 py-2.5 text-left text-[12px] text-amber-200 transition hover:bg-surface2"
                onClick={() => {
                  setOpen(false);
                  void dispatchAction({
                    kind: "do_for_me",
                    label: "Do this for me",
                    plan: {
                      kind: "task",
                      clientId: draft.target_id,
                      subject: draft.title,
                    },
                    reason: draft.body,
                  });
                }}
              >
                Do this for me
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className="flex w-full px-3 py-2.5 text-left text-[12px] text-text transition hover:bg-surface2"
              onClick={() => {
                setOpen(false);
                void dispatchAction({
                  kind: "investigate",
                  label: "Edit draft",
                  question: `Sharpen this ${draft.kind} draft before I approve.\nTitle: ${draft.title}\nBody: ${draft.body}`,
                  context: draft.target_id
                    ? `Client id: ${draft.target_id}`
                    : undefined,
                });
              }}
            >
              Edit draft
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full px-3 py-2.5 text-left text-[12px] text-text transition hover:bg-surface2"
              onClick={() => {
                setOpen(false);
                void dispatchAction({
                  kind: "snooze",
                  label: "Snooze 1d",
                  itemKey: `draft:${draft.id}`,
                  minutes: 1440,
                });
              }}
            >
              Snooze 1d
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full px-3 py-2.5 text-left text-[12px] text-text transition hover:bg-surface2"
              onClick={() => {
                setOpen(false);
                void dispatchAction({
                  kind: "investigate",
                  label: "Reassign",
                  question: `Who else on the team should own the next step for this ${draft.kind} (${draft.title})? Internal reassignment only — draft a recommendation.`,
                  context: draft.target_id
                    ? `Client id: ${draft.target_id}`
                    : undefined,
                });
              }}
            >
              Reassign
            </button>
          </div>
        )}
      </div>
    </>
  );
}

function KindIcon({ kind }: { kind: DraftAction["kind"] }) {
  if (kind === "email") return <Mail size={13} />;
  if (kind === "call") return <Phone size={13} />;
  if (kind === "update") return <Pencil size={13} />;
  return <ListTodo size={13} />;
}

export function DraftActionCard({
  draft: original,
  index,
  status,
  onApprove,
  onDismiss,
  compact,
}: {
  draft: StreamedDraft;
  index: number;
  status: DraftCardStatus;
  onApprove: (draft:StreamedDraft) => void;
  onDismiss: () => void;
  compact?: boolean;
}) {
  const [edits,setEdits] = useState<Partial<Pick<StreamedDraft,"kind"|"title"|"body">>>({});
  const draft = {...original,...edits};
  const review = useRef<HTMLDialogElement>(null);
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const base = useSfInstanceUrl();
  const targetHref =
    base && inferSalesforceObjectFromId(draft.target_id)
      ? lightningRecordViewUrl(base, draft.target_id)
      : null;

  const stagger =
    index === 0 ? "stagger-1" : index === 1 ? "stagger-2" : "stagger-3";
  if (compact) {
    return (
      <div
        className={cn(
          "mt-2 rounded-lg border border-border-soft/80 bg-surface2/50 px-3 py-2.5",
          stagger
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <span
              className={cn(
                "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                draft.kind === "email" && "bg-accent/15 text-accent",
                draft.kind === "call" && "bg-accent-2/15 text-accent-2",
                draft.kind === "update" && "bg-accent-warm/15 text-accent-warm",
                draft.kind === "task" && "bg-emerald-400/15 text-emerald-300"
              )}
            >
              <KindIcon kind={draft.kind} />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[12px] font-medium text-text">
                <BriefRichText
                  text={stripDraftDisplayNoise(draft.title)}
                  clientId={draft.target_id}
                  linkClassName="font-semibold"
                  probeCoListedNames
                />
              </div>
              <div className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-text-muted/70">
                {draft.kind}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            {status.kind === "idle" && (
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={onDismiss}
                  className="min-h-[44px] min-w-[44px] rounded-md border border-border-soft px-2 text-[11px] text-text-muted hover:border-border hover:text-text md:min-h-0 md:min-w-0"
                >
                  <X size={12} className="mx-auto md:mx-0" />
                </button>
                <button
                  type="button"
                  onClick={()=>onApprove(draft)}
                  className="min-h-[44px] min-w-[44px] rounded-md bg-accent-sheen px-2.5 text-[11px] font-medium text-bg shadow-glow md:min-h-0 md:min-w-0"
                >
                  <Check size={12} className="mx-auto md:mx-0" />
                </button>
              </div>
            )}
            {status.kind === "executing" && (
              <Loader2 size={12} className="animate-spin text-accent" />
            )}
            {status.kind === "done" && (
              <span className="text-[11px] text-emerald-300">Done</span>
            )}
            {status.kind === "error" && (
              <span className="max-w-[120px] text-right text-[10px] text-red-300">
                {status.message}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <li className={cn("draft-card",overflowMenuOpen && "relative z-[210]")}>
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded-full",
                draft.kind === "email" && "bg-accent/15 text-accent",
                draft.kind === "call" && "bg-accent-2/15 text-accent-2",
                draft.kind === "update" && "bg-accent-warm/15 text-accent-warm",
                draft.kind === "task" && "bg-emerald-400/15 text-emerald-300"
              )}
            >
              <KindIcon kind={draft.kind} />
            </span>
            <div
              className="flex items-center gap-2 text-[11px] uppercase tracking-[0.14em] text-text-muted"
              title={
                typeof draft.confidence === "number"
                  ? `Internal fit estimate: ${Math.round(draft.confidence)}%`
                  : undefined
              }
            >
              <span>{draft.kind}</span>
            </div>
          </div>
          {targetHref ? (
            <a
              href={targetHref}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 font-mono text-[10px] text-accent underline decoration-accent/35 underline-offset-2 hover:decoration-accent"
              data-sf-record-id={draft.target_id}
            >
              {draft.target_object}
            </a>
          ) : (
            <div
              className="font-mono text-[10px] text-text-muted/60"
              data-sf-record-id={draft.target_id}
            >
              {draft.target_object}
            </div>
          )}
        </div>

        <h3>
          <BriefRichText
            text={stripDraftDisplayNoise(draft.title)}
            clientId={draft.target_id}
            linkClassName="font-semibold"
            probeCoListedNames
          />
        </h3>
        <blockquote className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed text-text-muted">
          <BriefRichText
            text={stripDraftDisplayNoise(draft.body)}
            clientId={draft.target_id}
            probeCoListedNames
          />
        </blockquote>
        {draft.rationale && (
          <div className="mt-3 flex items-start gap-2 text-[12px] italic text-text-muted/80">
            <Sparkles
              size={11}
              className="mt-[3px] shrink-0 text-accent-2/80"
            />
            <span>
              <BriefRichText
                text={stripDraftDisplayNoise(draft.rationale)}
                clientId={draft.target_id}
                probeCoListedNames
              />
            </span>
          </div>
        )}

        <button type="button" className="review" onClick={()=>review.current?.showModal()}>{status.kind==="idle"?"Review draft":"View action"}</button>
        <dialog ref={review} aria-label="Review draft"><div className="drawerhead"><small>{draft.kind}</small><button aria-label="Close draft" className="drawer-x" onClick={()=>review.current?.close()}>×</button></div><h2>Review draft</h2>
        {status.kind==="idle" ? <>
          <label className="field">Action type<select value={draft.kind} onChange={e=>setEdits({...edits,kind:e.target.value as StreamedDraft["kind"]})}>
            <option value="call">Call script</option><option value="email">Email</option><option value="task">Task</option><option value="update">Record update</option>
          </select></label>
          <label className="field">Title<input maxLength={255} value={draft.title} onChange={e=>setEdits({...edits,title:e.target.value})}/></label>
          <label className="field">Draft text<textarea maxLength={32000} value={draft.body} onChange={e=>setEdits({...edits,body:e.target.value})}/></label>
        </> : <><h3>{draft.title}</h3><p>{draft.body}</p></>}
        {targetHref && <a href={targetHref} target="_blank" rel="noreferrer">Open related {draft.target_object.toLowerCase()}</a>}
        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          {status.kind === "idle" && draft.body.trim() && draft.title.trim() && (
            <DraftIdleActions
              draft={draft}
              onApprove={()=>onApprove(draft)}
              onDismiss={onDismiss}
              onOverflowOpenChange={setOverflowMenuOpen}
            />
          )}
          {status.kind === "executing" && (
            <span className="flex items-center gap-2 text-[12px] text-text-muted">
              <Loader2 size={12} className="animate-spin text-accent" />
              Writing through CRM…
            </span>
          )}
          {status.kind === "done" && (
            <span
              className="flex items-center gap-2 text-[12px] text-emerald-300"
              data-sf-record-id={status.recordId ?? undefined}
            >
              <Check size={12} />
              Executed
            </span>
          )}
          {status.kind === "error" && (
            <div className="flex items-center gap-2 text-[12px] text-red-300">
              <X size={12} />
              {status.message}
            </div>
          )}
        </div>
        </dialog>
      </div>
    </li>
  );
}
