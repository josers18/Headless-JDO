"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AskDataBar, type AskDataBarRef } from "./AskDataBar";
import { StarterPrompts } from "./StarterPrompts";

/**
 * Entry-state container for /ask — greets the banker, surfaces 6 starter
 * prompts, and hosts the fixed-bottom AskDataBar. On submit we create a
 * thread via /api/ask-threads and navigate to /ask/[id] with the question
 * carried via sessionStorage so Conversation can auto-submit the first
 * turn without a round-trip through the URL.
 */
export function AskDataEntry() {
  const router = useRouter();
  const barRef = useRef<AskDataBarRef | null>(null);
  const [error,setError]=useState("");
  const [busy, setBusy] = useState(false);

  function handlePickPrompt(prompt: string) {
    barRef.current?.setValue(prompt);
  }

  async function handleSubmit(question: string) {
    if (busy) return;
    setBusy(true);setError("");
    try {
      const res = await fetch("/api/ask-threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "New conversation" }),
      });
      if (!res.ok) throw Error("Thread creation failed");
      const data = (await res.json()) as { thread: { id: string } };
      // Hand the initial question off to the Conversation component. The
      // pending-question key is thread-scoped so leaving this tab mid-flow
      // doesn't accidentally replay the question later.
      try {
        sessionStorage.setItem(
          `ask-data:pending:${data.thread.id}`,
          question
        );
      } catch {
        /* storage disabled — Conversation just won't auto-fire */
      }
      router.push(`/ask/${data.thread.id}`);
    } catch {setError("The conversation could not be created. Your question is ready to retry.");} finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section><h2>New conversation</h2>
        {error && <p role="alert">{error}</p>}
        <StarterPrompts onPick={handlePickPrompt}/>
      </section>
      <AskDataBar
        innerRef={barRef}
        onSubmit={handleSubmit}
        disabled={busy}
      />
    </>
  );
}
