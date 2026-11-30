"use client";

import { StudyGlyph } from "@/components/horizon/StudyGlyph";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { ArrowUp, Mic, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSpeechInput } from "@/lib/client/useSpeechInput";

export type AnalyzeBarRef = {
  setValue: (next: string) => void;
  focus: () => void;
};

export type AnalyzeBarProps = {
  onSubmit: (question: string) => void;
  onCancel?: () => void;
  placeholder?: string;
  disabled?: boolean;
  streaming?: boolean;
  innerRef?: React.RefObject<AnalyzeBarRef | null>;
};

/**
 * Ask bar for Analyze. Inline within the main column (not fixed-bottom
 * like Today's AskBar) so the sidebar and the slide-in metric drawer
 * (T2-5) don't overlap it. Mirrors the AskBar / AskDataBar voice-input
 * pattern via Web Speech API + useSpeechInput.
 */
export function AnalyzeBar({
  onSubmit,
  onCancel,
  placeholder = "Ask this model a question…",
  disabled = false,
  streaming = false,
  innerRef,
}: AnalyzeBarProps) {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const speech = useSpeechInput();

  // Stream interim + final transcript into the input while dictating.
  useEffect(() => {
    if (!speech.supported) return;
    const combined = [speech.transcript, speech.interim]
      .filter(Boolean)
      .join(" ");
    if (combined) setValue(combined);
  }, [speech.transcript, speech.interim, speech.supported]);

  function toggleMic() {
    if (speech.listening) speech.stop();
    else speech.start();
  }

  const doFocus = useCallback(() => {
    inputRef.current?.focus();
  }, []);

  useImperativeHandle(
    innerRef as React.RefObject<AnalyzeBarRef | null>,
    () => ({
      setValue: (next: string) => {
        setValue(next);
        requestAnimationFrame(doFocus);
      },
      focus: doFocus,
    }),
    [doFocus]
  );

  // ⌘K focus the input. Scoped to Analyze — this pill only mounts on
  // /analyze/[modelId].
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.isContentEditable)
      )
        return;
      e.preventDefault();
      doFocus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doFocus]);

  function submit() {
    const q = value.trim();
    if (!q || disabled || streaming) return;
    if (speech.listening) speech.stop();
    onSubmit(q);
    setValue("");
  }

  return (
    <div className="flex flex-col gap-2">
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
        aria-label="Ask the selected semantic model"
      >


        {speech.supported && (
          <button
            type="button"
            onClick={toggleMic}
            disabled={disabled || streaming}
            className={cn(
              "relative flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl transition duration-fast md:h-9 md:w-9 md:min-h-0 md:min-w-0",
              speech.listening
                ? "bg-accent text-bg shadow-glow"
                : "bg-surface2 text-text-muted hover:text-text",
              (disabled || streaming) && "opacity-40"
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
        )}

        <input
          id="analyze-thread-input"
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={
            speech.listening
              ? "Listening…"
              : streaming
                ? "Analyzing…"
                : placeholder
          }
          className="relative min-h-[44px] flex-1 bg-transparent py-2 text-[15px] text-text placeholder:text-text-muted focus:outline-none md:min-h-0 md:py-0"
          aria-label="Ask this model"
          disabled={disabled || streaming}
        />

        {streaming && onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-surface2 text-text-muted transition hover:text-text md:h-9 md:w-9 md:min-h-0 md:min-w-0"
            aria-label="Stop"
          >
            <Square size={14} />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!value.trim() || disabled}
            className="send"
            aria-label="Send"
          >
            ↑
          </button>
        )}
      </form>
    </div>
  );
}
