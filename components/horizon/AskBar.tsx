"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useViewportSection } from "@/hooks/useViewportSection";
import {
  HORIZON_ASK_SUBMIT,
  HORIZON_FOCUS_CLIENT,
  HORIZON_PREP_SUBMIT,
  HORIZON_SIGN_OUT,
  dispatchHorizonAskSubmit,
  type HorizonAskSubmitDetail,
  type HorizonPrepSubmitDetail,
} from "@/lib/client/horizonEvents";
import { validateAskThreadMessages } from "@/lib/ask/thread";
import {
  ArrowUp,
  Check,
  Loader2,
  Mail,
  Mic,
  Pencil,
  Phone,
  ListTodo,
  Square,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAgentStream } from "@/lib/client/useAgentStream";
import { useSpeechInput } from "@/lib/client/useSpeechInput";
import { InferenceModelBadge } from "./InferenceModelBadge";
import { ReasoningTrail } from "./ReasoningTrail";
import {
  sanitizeNarrative,
  stripActionsTail,
} from "@/lib/client/sanitizeNarrative";
import { extractActions } from "@/lib/client/extractActions";
import { extractFollowUps } from "@/lib/client/extractFollowUps";
import { stripDraftDisplayNoise } from "@/lib/client/stripSalesforceIds";
import { MarkdownView } from "./MarkdownView";
import { PrepBriefingPanel } from "./PrepBriefingPanel";
import { tryParseJson } from "@/lib/client/jsonStream";
import { useSessionUsage } from "@/components/horizon/SessionUsageProvider";
import {
  isValidPrepPayload,
  type PrepBriefingPayload,
} from "@/lib/client/prepDraft";
import type { DraftAction } from "@/types/horizon";
import type { AskThreadMessage } from "@/types/ask-thread";
import { ASK_THREAD_STORAGE_KEY } from "@/types/ask-thread";

// The Ask bar is pinned to the bottom of every page. It has two jobs:
//  1) Receive banker questions and stream the answer back inline above the
//     input.
//  2) Project "intelligent activity" when idle — the accent gradient and
//     the ambient glow reinforce that this is not just a chat box.
export function AskBar() {
  const [focus, setFocus] = useState(false);
  const [value, setValue] = useState("");
  const [lastQuestion, setLastQuestion] = useState("");
  const [thread, setThread] = useState<AskThreadMessage[]>([]);
  const [actionStatus, setActionStatus] = useState<
    Record<string, InlineActionStatus>
  >({});
  /** When set, floating panel renders prep JSON as PrepBriefingPanel (not raw prose). */
  const [prepSession, setPrepSession] = useState<{
    clientId: string;
    clientName?: string;
  } | null>(null);
  const [focusLine, setFocusLine] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { placeholder: scrollPlaceholder, contextLine } = useViewportSection();
  const {
    narrative,
    steps,
    iterationUsage,
    state,
    error,
    inferenceMeta,
    start,
    cancel,
    reset,
  } = useAgentStream();
  const { bumpLive, refresh } = useSessionUsage();
  const speech = useSpeechInput();

  const askContext = useMemo(() => {
    const parts = [contextLine, focusLine].filter(
      (s): s is string => Boolean(s && s.trim())
    );
    return parts.length ? parts.join("\n") : undefined;
  }, [contextLine, focusLine]);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(ASK_THREAD_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setThread(parsed as AskThreadMessage[]);
        }
      }
    } catch {
      /* ignore corrupt storage */
    }
  }, []);

  const persistThreadFromServer = useCallback((messages: AskThreadMessage[]) => {
    setThread(messages);
    try {
      sessionStorage.setItem(ASK_THREAD_STORAGE_KEY, JSON.stringify(messages));
    } catch {
      /* quota / private mode */
    }
  }, []);

  const newConversation = useCallback(() => {
    setThread([]);
    try {
      sessionStorage.removeItem(ASK_THREAD_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    reset();
    setLastQuestion("");
    setValue("");
    setActionStatus({});
    setPrepSession(null);
  }, [reset]);

  useEffect(() => {
    const fn = () => newConversation();
    window.addEventListener(HORIZON_SIGN_OUT, fn);
    return () => window.removeEventListener(HORIZON_SIGN_OUT, fn);
  }, [newConversation]);

  // Pipe live dictation into the input. `interim` is the word-in-progress;
  // `transcript` is the finalized text. Concatenating gives the banker
  // instant feedback without duplicating already-committed words.
  useEffect(() => {
    if (!speech.listening) return;
    const merged = [speech.transcript, speech.interim]
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (merged) setValue(merged);
  }, [speech.listening, speech.transcript, speech.interim]);

  useEffect(() => {
    const onFocusClient = (e: Event) => {
      const ce = e as CustomEvent<{ name?: string; clientId?: string }>;
      const name = ce.detail?.name?.trim();
      if (name) {
        setFocusLine(
          `The banker opened a client sheet for "${name}"${
            ce.detail?.clientId
              ? ` (Salesforce record id ${ce.detail.clientId}).`
              : "."
          }`
        );
      }
    };
    window.addEventListener(HORIZON_FOCUS_CLIENT, onFocusClient);
    return () => window.removeEventListener(HORIZON_FOCUS_CLIENT, onFocusClient);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
      if (e.key === "Escape" && state === "streaming") {
        e.preventDefault();
        cancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, cancel]);

  const submitWithQuestion = useCallback(
    async (qRaw: string, ghostContext?: string, fromGhost?: boolean) => {
      const q = qRaw.trim();
      if (!q || state === "streaming") return;
      if (speech.listening) speech.stop();
      setPrepSession(null);
      setLastQuestion(q);
      setValue("");
      setActionStatus({});
      let messages: AskThreadMessage[] = [
        ...thread,
        { role: "user", content: q },
      ];
      const merged =
        [askContext, ghostContext]
          .filter((x) => x && String(x).trim().length > 0)
          .join("\n") || undefined;
      const check = validateAskThreadMessages(messages);
      if (!check.ok) {
        /** Session thread can drift from strict OpenAI shape → POST /api/ask 400. */
        messages = [{ role: "user", content: q }];
        setThread([]);
        try {
          sessionStorage.removeItem(ASK_THREAD_STORAGE_KEY);
        } catch {
          /* ignore */
        }
      }
      const base = merged ? { messages, context: merged } : { messages };
      const body =
        fromGhost === true ? { ...base, source: "ghost" as const } : base;
      await start("/api/ask", body, {
        onThreadSnapshot: persistThreadFromServer,
        onUsage: bumpLive,
      });
    },
    [askContext, bumpLive, persistThreadFromServer, speech, start, state, thread]
  );

  const submitPrep = useCallback(
    async (detail: HorizonPrepSubmitDetail) => {
      const id = detail.clientId?.trim();
      if (!id || state === "streaming") return;
      if (speech.listening) speech.stop();
      const label = detail.clientName?.trim() ?? id;
      setPrepSession({ clientId: id, clientName: detail.clientName });
      setLastQuestion(
        `Prep briefing · ${label}${detail.reason ? ` (${detail.reason})` : ""}`
      );
      setValue("");
      setActionStatus({});
      await start(
        "/api/prep",
        {
          clientId: id,
          clientName: detail.clientName,
          reason: detail.reason,
        },
        { onUsage: bumpLive }
      );
    },
    [bumpLive, speech, start, state]
  );

  useEffect(() => {
    const onAsk = (e: Event) => {
      const ce = e as CustomEvent<HorizonAskSubmitDetail>;
      const q = ce.detail?.q?.trim();
      if (!q || state === "streaming") return;
      void submitWithQuestion(
        q,
        ce.detail?.context,
        Boolean(ce.detail?.fromGhost)
      );
    };
    window.addEventListener(HORIZON_ASK_SUBMIT, onAsk as EventListener);
    return () =>
      window.removeEventListener(HORIZON_ASK_SUBMIT, onAsk as EventListener);
  }, [state, submitWithQuestion]);

  useEffect(() => {
    const onPrep = (e: Event) => {
      const ce = e as CustomEvent<HorizonPrepSubmitDetail>;
      if (!ce.detail?.clientId?.trim()) return;
      void submitPrep(ce.detail);
    };
    window.addEventListener(HORIZON_PREP_SUBMIT, onPrep as EventListener);
    return () =>
      window.removeEventListener(HORIZON_PREP_SUBMIT, onPrep as EventListener);
  }, [submitPrep]);

  useEffect(() => {
    if (state === "done") refresh();
  }, [state, refresh]);

  async function submit() {
    await submitWithQuestion(value, undefined);
  }

  function toggleMic() {
    if (speech.listening) speech.stop();
    else speech.start();
  }

  // Defense-in-depth: even though the system prompt tells the model not
  // to echo raw tool output, occasionally it streams HTML 403 bodies or
  // stack traces into its prose. We scrub those before display.
  const cleanNarrative = useMemo(() => sanitizeNarrative(narrative), [narrative]);

  // Split the cleaned narrative into prose (markdown for display) and
  // parsed DraftAction[] (rendered as approve chips below). We then apply
  // one more pass (`stripActionsTail`) to the prose to hide any in-flight
  // or malformed `{"actions":[...]}` block that extractActions couldn't
  // parse yet. Without this, the JSON leaks as visible text during the
  // stream — exactly the Q1 demo failure mode.
  const { prose: afterActions, actions } = useMemo(
    () => extractActions(cleanNarrative),
    [cleanNarrative]
  );
  // Follow-up suggestions live in a SECOND optional ```json fence that
  // the Ask Bar prompt can append after the actions block. We parse it
  // off the prose remnant (already has the actions block removed) so
  // both tails are peeled cleanly in order.
  const { prose: rawProse, suggestions: followUps } = useMemo(
    () => extractFollowUps(afterActions),
    [afterActions]
  );
  const prose = useMemo(() => stripActionsTail(rawProse), [rawProse]);
  // Count completed assistant turns in the persisted thread. The live
  // streaming response is NOT in `thread` yet (it's committed on
  // thread_snapshot at stream end), so this counts prior turns only.
  // We gate follow-ups on `< 3` so the 3rd committed turn is the last
  // one to show pills; turn 4 renders with none.
  const assistantTurnCount = useMemo(
    () => thread.filter((m) => m.role === "assistant").length,
    [thread]
  );
  const showFollowUps =
    state !== "streaming" &&
    followUps.length > 0 &&
    assistantTurnCount < 3 &&
    !prepSession;

  const prepPayload = useMemo((): PrepBriefingPayload | null => {
    if (!prepSession) return null;
    const parsed = tryParseJson<unknown>(cleanNarrative);
    if (!parsed || !isValidPrepPayload(parsed)) return null;
    return parsed;
  }, [prepSession, cleanNarrative]);

  const showPrepStructured = Boolean(prepSession && prepPayload);
  const showPrepPlaceholder =
    Boolean(prepSession) && !prepPayload && state === "streaming";

  async function approveAction(d: DraftAction) {
    setActionStatus((s) => ({ ...s, [d.id]: { kind: "executing" } }));
    try {
      const res = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: d }),
      });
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

  const showPanel = Boolean(
    lastQuestion &&
      (prose || actions.length > 0 || steps.length > 0 || error ||
        state === "streaming")
  );

  return (
    <div className="pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4 bottom-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
      <div className="pointer-events-auto flex w-full max-w-[760px] flex-col gap-3">
        {showPanel && (
          <div
            className="animate-fade-rise overflow-visible rounded-2xl border border-text/15 shadow-[0_28px_60px_-30px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-md"
            style={{
              backgroundColor:
                "color-mix(in oklab, var(--hz-surface-raised) 92%, white 6%)",
            }}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border-soft/80 bg-black/20 px-5 py-3">
              <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-text-muted">
                <span
                  className={cn(
                    "inline-block h-[6px] w-[6px] rounded-full bg-accent",
                    state === "streaming" && "animate-glow-pulse"
                  )}
                />
                {prepSession ? "Prep briefing" : "Asked"}
                <InferenceModelBadge meta={inferenceMeta} />
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={newConversation}
                  className="rounded-md px-2 py-1 text-[11px] text-text-muted hover:bg-surface2 hover:text-text"
                >
                  New conversation
                </button>
                <button
                  type="button"
                  onClick={() => {
                    reset();
                    setLastQuestion("");
                    setPrepSession(null);
                  }}
                  className="rounded-md p-1 text-text-muted hover:bg-surface2 hover:text-text"
                  aria-label="Dismiss"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
            <div className="px-5 py-4">
              <div className="text-[14px] font-medium text-text">{lastQuestion}</div>
              {error && (
                <div className="mt-3 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger/90">
                  {error}
                </div>
              )}
              {showPrepStructured && prepSession && prepPayload && (
                <PrepBriefingPanel
                  payload={prepPayload}
                  clientId={prepSession.clientId}
                  actionStatus={actionStatus}
                  onExecute={approveAction}
                />
              )}
              {showPrepPlaceholder && (
                <div className="mt-4 space-y-3 text-left">
                  <p className="text-[13px] text-text-muted">
                    Generating briefing…
                  </p>
                  <div className="h-16 w-full max-w-md rounded-lg shimmer" />
                  <div className="h-10 w-full max-w-sm rounded-lg shimmer" />
                </div>
              )}
              {!showPrepStructured &&
                prose &&
                !(prepSession && !prepPayload && state === "streaming") && (
                  <div className="mt-3 max-w-full overflow-x-auto">
                    <MarkdownView source={prose} />
                    {state === "streaming" && (
                      <span className="ml-0.5 inline-block h-[14px] w-[2px] translate-y-[2px] animate-pulse bg-accent" />
                    )}
                  </div>
                )}
              {!showPrepStructured &&
                prepSession &&
                !prepPayload &&
                state !== "streaming" &&
                prose && (
                  <>
                    <div className="mt-3 rounded-md border border-border-soft/80 bg-surface2/40 px-3 py-2 text-[12px] text-text-muted">
                      Briefing did not parse as structured JSON. Showing raw
                      response below.
                    </div>
                    <div className="mt-2">
                      <MarkdownView source={prose} />
                    </div>
                  </>
                )}
              {!prose &&
                !showPrepStructured &&
                !showPrepPlaceholder &&
                state === "streaming" &&
                steps.length === 0 && (
                  <div className="mt-3 h-4 w-32 rounded shimmer" />
                )}
              {!showPrepStructured && actions.length > 0 && (
                <InlineActions
                  actions={actions}
                  status={actionStatus}
                  onApprove={approveAction}
                  onDismiss={dismissAction}
                />
              )}
              {showFollowUps && <FollowUpPills suggestions={followUps} />}
              {steps.length > 0 && (
                <div className="mt-4">
                  <ReasoningTrail inferenceMeta={inferenceMeta}
                    steps={steps}
                    iterationUsage={iterationUsage}
                    defaultOpen={false}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {speech.error && (
          <div className="mx-auto max-w-prose rounded-md border border-danger/30 bg-danger/10 px-3 py-1.5 text-[11px] text-danger/90">
            Voice input: {speech.error}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className={cn(
            // The Ask Bar must pop above the cards that share `--hz-surface`.
            // We over-mix surface-raised with a touch of white via
            // color-mix() and use a brighter border + inset top-line so
            // the bar reads as a clearly elevated surface on dark themes
            // without going chalky on light ones.
            "group relative flex items-center gap-3 overflow-hidden rounded-2xl border border-text/15 px-4 py-3 shadow-ask-lift backdrop-blur-md transition-all duration-med ease-out",
            focus
              ? "border-accent/50 shadow-glow"
              : "hover:border-text/25",
            speech.listening && "border-accent/60 shadow-glow"
          )}
          style={{
            backgroundColor:
              "color-mix(in oklab, var(--hz-surface-raised) 92%, white 6%)",
          }}
        >
          {/* Ambient accent gradient on focus — sits underneath the input. */}
          <div
            className={cn(
              "pointer-events-none absolute inset-x-0 -top-px h-px bg-accent-sheen opacity-0 transition-opacity duration-med",
              (focus || speech.listening) && "opacity-80"
            )}
            aria-hidden
          />

          {speech.supported && (
            <>
              <button
                type="button"
                onClick={toggleMic}
                disabled={state === "streaming"}
                className={cn(
                  "relative flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl transition duration-fast md:h-9 md:w-9 md:min-h-0 md:min-w-0",
                  speech.listening
                    ? "bg-accent text-bg shadow-glow"
                    : "bg-surface2 text-text-muted hover:text-text",
                  state === "streaming" && "opacity-40"
                )}
                aria-label={speech.listening ? "Stop dictating" : "Dictate"}
                title={speech.listening ? "Stop dictating" : "Dictate"}
              >
                <Mic size={15} />
                {speech.listening && (
                  <span
                    className="pointer-events-none absolute inset-0 rounded-xl bg-accent/50 blur-md animate-glow-pulse"
                    aria-hidden
                  />
                )}
              </button>
              {speech.listening && (
                <div className="hidden shrink-0 max-md:flex">
                  <VoiceWaveform />
                </div>
              )}
            </>
          )}
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onFocus={() => setFocus(true)}
            onBlur={() => setFocus(false)}
            placeholder={
              speech.listening
                ? "Listening…"
                : `${scrollPlaceholder} (⌘K)`
            }
            className="relative min-h-[44px] flex-1 bg-transparent py-2 text-[15px] text-text placeholder:text-text-muted focus:outline-none md:min-h-0 md:py-0"
            aria-label="Ask Horizon"
          />
          {state === "streaming" ? (
            <button
              type="button"
              onClick={cancel}
              className="relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-surface2 text-text-muted transition hover:text-text md:h-9 md:w-9 md:min-h-0 md:min-w-0"
              aria-label="Stop"
            >
              <Square size={14} />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!value.trim()}
              className={cn(
                "relative flex min-h-[44px] min-w-[44px] items-center justify-center overflow-hidden rounded-xl transition duration-med md:h-9 md:w-9 md:min-h-0 md:min-w-0",
                value.trim()
                  ? "bg-accent-sheen text-bg shadow-glow"
                  : "bg-surface2 text-text-muted"
              )}
              aria-label="Send"
            >
              <ArrowUp size={16} strokeWidth={2.4} />
              {value.trim() && (
                <span className="sheen-overlay" aria-hidden />
              )}
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

// Quiet, italic continuation pills rendered below the agent's answer (and
// below any InlineActions) inside the Ask response panel. Click sends the
// pill text as a new turn on the SAME thread via HORIZON_ASK_SUBMIT —
// same submission path GhostPrompt uses, so prior tool context is
// preserved and we don't duplicate plumbing.
//
// Visual treatment is deliberately dimmer than InlineActions or
// GhostPrompt: transparent bg, italic, text-muted. These read as
// "thoughts the agent has" rather than buttons.
function FollowUpPills({ suggestions }: { suggestions: string[] }) {
  return (
    <div
      className="mt-4 flex flex-wrap items-center gap-2"
      role="group"
      aria-label="Suggested follow-ups"
    >
      {suggestions.map((s, i) => (
        <button
          key={`${i}:${s}`}
          type="button"
          title={s}
          onClick={() => dispatchHorizonAskSubmit({ q: s })}
          style={{ animationDelay: `${i * 80}ms` }}
          className="animate-fade-rise inline-flex max-w-full items-center gap-1.5 rounded-full border border-border-soft/60 bg-transparent px-3 py-1.5 text-left text-[12px] italic leading-snug text-text-muted/90 transition-colors duration-fast hover:border-accent/40 hover:bg-surface2/40 hover:text-text"
        >
          <span className="truncate">{s}</span>
        </button>
      ))}
    </div>
  );
}

function VoiceWaveform() {
  return (
    <div
      className="flex h-6 items-end gap-0.5 px-0.5"
      aria-hidden
    >
      {[12, 18, 14, 20].map((h, i) => (
        <span
          key={i}
          className="w-[3px] rounded-full bg-accent/90 animate-pulse"
          style={{
            height: h,
            animationDelay: `${i * 120}ms`,
          }}
        />
      ))}
    </div>
  );
}

// ---------- Inline action chips (compact approval UI for Ask responses) ----------

type InlineActionStatus =
  | { kind: "idle" }
  | { kind: "executing" }
  | { kind: "done"; recordId?: string }
  | { kind: "dismissed" }
  | { kind: "error"; message: string };

function InlineActions({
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
