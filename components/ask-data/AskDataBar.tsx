"use client";

import { StudyGlyph } from "@/components/horizon/StudyGlyph";
import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useSpeechInput } from "@/lib/client/useSpeechInput";
import { cn } from "@/lib/utils";

export type AskDataBarRef = {
  /** Populate the textbox (used by starter-pill clicks and future flows). */
  setValue: (next: string) => void;
  /** Push focus into the input. */
  focus: () => void;
};

export type AskDataBarProps = {
  onSubmit: (question: string) => void;
  placeholder?: string;
  disabled?: boolean;
  clearOnSubmit?: boolean;
  innerRef?: React.RefObject<AskDataBarRef | null>;
};

export function AskDataBar(props: AskDataBarProps) {
  const {
    onSubmit,
    placeholder = "Ask about your book… (⌘K)",
    disabled = false,
    clearOnSubmit = false,
    innerRef,
  } = props;

  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const speech = useSpeechInput();

  const doFocus = useCallback(() => {
    requestAnimationFrame(()=>inputRef.current?.focus());
  }, []);

  useImperativeHandle(
    innerRef as React.RefObject<AskDataBarRef | null>,
    () => ({
      setValue: (next: string) => {
        setValue(next);
        // Next tick — input has to rerender before we move the caret.
        requestAnimationFrame(doFocus);
      },
      focus: doFocus,
    }),
    [doFocus]
  );

  // ⌘K / Ctrl+K → focus the pill. Mirrors AskBar, scoped to this component
  // so it does not conflict with Today's AskBar on `/` (this bar is only
  // mounted on `/ask`, so there is no collision).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() !== "k") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) {
        // Already in an input field — let the browser handle it.
        return;
      }
      e.preventDefault();
      doFocus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doFocus]);

  // Stream transcript into the input while the user dictates.
  useEffect(() => {
    if (!speech.supported) return;
    const combined = [speech.transcript, speech.interim].filter(Boolean).join(" ");
    if (combined) setValue(combined);
  }, [speech.transcript, speech.interim, speech.supported]);

  function toggleMic() {
    if (speech.listening) speech.stop();
    else speech.start();
  }

  function submit() {
    const q = value.trim();
    if (!q || disabled) return;
    onSubmit(q);
    if (clearOnSubmit) setValue("");
  }

  return (
    <div className="thread-composer">
        {speech.error && (
          <div className="mx-auto max-w-prose rounded-md border border-danger/30 bg-danger/10 px-3 py-1.5 text-[11px] text-danger/90">
            Voice input: {speech.error}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="study-composer"
      >


          {speech.supported && (
            <>
              <button
                type="button"
                onClick={toggleMic}
                className={cn(
                  "relative flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl transition duration-fast md:h-9 md:w-9 md:min-h-0 md:min-w-0",
                  speech.listening
                    ? "bg-accent text-bg shadow-glow"
                    : "bg-surface2 text-text-muted hover:text-text"
                )}
                aria-label={speech.listening ? "Stop dictating" : "Dictate"}
                title={speech.listening ? "Stop dictating" : "Dictate"}
              >
                <StudyGlyph kind="mic"/>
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
            id="ask-thread-input"
            ref={inputRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={speech.listening ? "Listening…" : placeholder}
            className="relative min-h-[44px] flex-1 bg-transparent py-2 text-[15px] text-text placeholder:text-text-muted focus:outline-none md:min-h-0 md:py-0"
            aria-label="Ask My Data"
          />

          <button
            type="submit"
            disabled={!value.trim() || disabled}
            className="send"
            aria-label="Send"
          >
            ↑
            {value.trim() && !disabled && (
              <span className="sheen-overlay" aria-hidden />
            )}
          </button>
        </form>
    </div>
  );
}

// Private copy of Today AskBar's VoiceWaveform. Kept local rather than
// refactored out because CLAUDE.md §T0 "additive, not refactoring" —
// touching AskBar.tsx to export VoiceWaveform would ripple into Today's
// rendered HTML signature and we want Today unchanged.
function VoiceWaveform() {
  return (
    <div className="flex h-6 items-end gap-0.5 px-0.5" aria-hidden>
      {[12, 18, 14, 20].map((h, i) => (
        <span
          key={i}
          className="w-[3px] rounded-full bg-accent/90 animate-pulse"
          style={{ height: h, animationDelay: `${i * 120}ms` }}
        />
      ))}
    </div>
  );
}
