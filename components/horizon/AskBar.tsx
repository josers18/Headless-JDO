"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useViewportSection } from "@/hooks/useViewportSection";
import {
  HORIZON_FOCUS_CLIENT,
  HORIZON_SIGN_OUT,
  dispatchHorizonAskSubmit,
} from "@/lib/client/horizonEvents";
import { restoreAskHistory, validateAskThreadMessages } from "@/lib/ask/thread";
import {
  ArrowUp,
  Mic,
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
import { MarkdownView } from "./MarkdownView";
import { useSessionUsage } from "@/components/horizon/SessionUsageProvider";
import { InlineActions,useInlineActions } from "./InlineActions";
import { useFollowOutput } from "./useFollowOutput";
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
  const {actionStatus,setActionStatus,approveAction,dismissAction}=useInlineActions();
  const [focusLine, setFocusLine] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { placeholder: scrollPlaceholder, contextLine } = useViewportSection();
  const {
    narrative,
    steps,
    iterationUsage,
    usage,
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
          const restored = restoreAskHistory(parsed as AskThreadMessage[]);
          setThread(restored);
          if (restored.some((message,i)=>message!==parsed[i])) sessionStorage.setItem(ASK_THREAD_STORAGE_KEY,JSON.stringify(restored));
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
      if(document.querySelector("dialog:modal"))return;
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
    async (qRaw: string) => {
      const q = qRaw.trim();
      if (!q || state === "streaming") return;
      if (speech.listening) speech.stop();
      setLastQuestion(q);
      setValue("");
      setActionStatus({});
      let messages: AskThreadMessage[] = [
        ...thread,
        { role: "user", content: q },
      ];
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
      const body = {messages, context:askContext};
      await start("/api/ask", body, {
        description:q,
        onThreadSnapshot: persistThreadFromServer,
        onUsage: bumpLive,
      });
    },
    [askContext, bumpLive, persistThreadFromServer, speech, start, state, thread]
  );

  useEffect(() => {
    if (state === "done") refresh();
  }, [state, refresh]);

  async function submit() {
    await submitWithQuestion(value);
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
    assistantTurnCount < 3;

  const latestQuestionIndex = lastQuestion ? thread.findLastIndex(m => m.role==="user" && m.content===lastQuestion) : -1;
  const previousMessages = latestQuestionIndex < 0 ? thread : thread.slice(0,latestQuestionIndex);
  const transcript=useFollowOutput(state==="streaming");
  const showPanel = Boolean(
    lastQuestion &&
      (prose || actions.length > 0 || steps.length > 0 || error ||
        state === "streaming")
  );

  return (
    <div className="study-ask">
      <div className="ask-inner">
        <div id="ask-conversation" ref={transcript}>
        {previousMessages.map((m,i) =>
          (m.role==="user" || (m.role==="assistant" && !m.tool_calls?.length)) && typeof m.content==="string" && m.content.trim() && <div key={i} className={m.role==="user"?"ask-user":"ask-answer"}><MarkdownView source={m.role==="user"?m.content:stripActionsTail(extractFollowUps(extractActions(sanitizeNarrative(m.content)).prose).prose)}/></div>)}
        {showPanel && (
          <div className="ask-pair">
            <div className="flex items-start justify-between gap-3 border-b border-border-soft/80 bg-black/20 px-5 py-3">
              <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-text-muted">
                <span
                  className={cn(
                    "inline-block h-[6px] w-[6px] rounded-full bg-accent",
                    state === "streaming" && "animate-glow-pulse"
                  )}
                />
                Asked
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
                  }}
                  className="rounded-md p-1 text-text-muted hover:bg-surface2 hover:text-text"
                  aria-label="Dismiss"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
            <div className="px-5 py-4">
              <div className="ask-user">{lastQuestion}</div>
              {error && (
                <div className="mt-3 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger/90">
                  {error}
                </div>
              )}
              {prose && (
                  <div className="mt-3 max-w-full overflow-x-auto">
                    <MarkdownView source={prose} />
                    {state === "streaming" && (
                      <span className="ml-0.5 inline-block h-[14px] w-[2px] translate-y-[2px] animate-pulse bg-accent" />
                    )}
                  </div>
                )}
              {!prose &&
                state === "streaming" &&
                steps.length === 0 && (
                  <div className="mt-3 h-4 w-32 rounded shimmer" />
                )}
              {actions.length > 0 && (
                <InlineActions
                  actions={actions}
                  status={actionStatus}
                  onApprove={approveAction}
                  onDismiss={dismissAction}
                />
              )}
              {showFollowUps && <FollowUpPills suggestions={followUps} messages={thread} />}
              {(steps.length > 0 || iterationUsage.length > 0 || !!usage) && (
                <div className="mt-4">
                  <ReasoningTrail component="Ask Horizon" inferenceMeta={inferenceMeta}
                    steps={steps}
                    usage={usage} iterationUsage={iterationUsage}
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

        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          id="composer"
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
function FollowUpPills({ suggestions,messages }: { suggestions: string[];messages:AskThreadMessage[] }) {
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
          onClick={() => dispatchHorizonAskSubmit({ q: s, messages, title:"Follow-up" })}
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
