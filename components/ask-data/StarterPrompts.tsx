"use client";

import { STARTER_PROMPTS } from "@/lib/ask/starterPrompts";

export type StarterPromptsProps = {
  /** Called when the banker clicks a pill. T1-1 wiring populates the input. */
  onPick: (prompt: string) => void;
};

export function StarterPrompts({ onPick }: StarterPromptsProps) {
  return (
    <div className="chips">
      {STARTER_PROMPTS.map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => onPick(p)}
        >
          {p}
        </button>
      ))}
    </div>
  );
}
