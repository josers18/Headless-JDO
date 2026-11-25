"use client";

import { getStarterQuestions } from "@/lib/analyze/modelStarterQuestions";

/**
 * Per-model preset question pills. Shown below the named-metric pills
 * on /analyze/[modelId] before the banker has submitted anything.
 *
 * Clicking a pill passes the question to onPick — the page wires that
 * to AnalyzeWorkbench which fires the agent turn immediately (matches
 * Ask My Data's starter-click-submits pattern).
 */
export function StarterQuestions({
  apiName,
  onPick,
  disabled = false,
}: {
  apiName: string;
  onPick: (question: string) => void;
  disabled?: boolean;
}) {
  const questions = getStarterQuestions(apiName);
  if (questions.length === 0) return null;

  return (
    <section className="mt-6">
      <div className="mb-3 text-[10px] font-medium uppercase tracking-[0.18em] text-text-muted">
        Try asking
      </div>
      <div className="chips">
        {questions.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => !disabled && onPick(q)}
            disabled={disabled}
          >
            {q}
          </button>
        ))}
      </div>
    </section>
  );
}
