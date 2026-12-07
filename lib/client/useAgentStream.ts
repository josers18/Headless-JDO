"use client";

import { observeTurn } from "./turnTelemetry";

import { useCallback, useRef, useState } from "react";
import type { Step, IterationUsage, RunUsage } from "@/components/horizon/ReasoningTrail";
import type { AskThreadMessage } from "@/types/ask-thread";
import type { InferenceBackend } from "@/lib/llm/inferenceClients";

/** Last inference stack reported by the server for this stream (SSE `inference_meta`). */
export type InferenceMeta = { runId?:string; backend: InferenceBackend; model: string; endpoint?: string };

/**
 * Shared client hook for streaming `/api/ask`, `/api/brief`, and
 * `/api/priority`. Parses our SSE protocol (see lib/sse/stream.ts) and
 * surfaces what the UI cares about:
 *   - `narrative`: accumulating text deltas (raw model output)
 *   - `steps`: reasoning trail with live per-step status
 *   - `state`: 'idle' | 'streaming' | 'done' | 'error'
 *   - `inferenceMeta`: backend + model id after the stream completes
 *
 * start(url)                → GET  (used for /api/priority)
 * start(url, body)          → POST (used for /api/ask, /api/brief)
 * start(url, body, opts)    → optional `onThreadSnapshot` for /api/ask
 */
export interface AgentStreamState {
  progress:string; partial:string; briefSnapshot:string;
  narrative: string;
  steps: Step[];
  usage: RunUsage | null;
  iterationUsage: IterationUsage[];
  state: "idle" | "streaming" | "done" | "error";
  error: string | null;
  inferenceMeta: InferenceMeta | null;
  toolCount: number;
  start: (
    url: string,
    body?: unknown,
    opts?: {
      description?: string;
      method?: "GET" | "POST";
      onProfileSnapshot?: (text: string) => void;
      onThreadSnapshot?: (messages: AskThreadMessage[]) => void;
      onUsage?: (u: {
        model: string;
        inputTokens: number;
        outputTokens: number;
        exact: boolean;
      }) => void;
    }
  ) => Promise<void>;
  cancel: () => void;
  reset: () => void;
}

const RETRYABLE_STATUS = new Set([502, 503]);
/** Inference occasionally returns 503 during bursts — extra attempts + backoff. */
const FETCH_MAX_ATTEMPTS = 5;

/** Hard cap for one SSE read (agent loop can run minutes; Heroku router may stall). */
const STREAM_READ_DEADLINE_MS = 240_000;

/**
 * If `reader.read()` never resolves (TCP open but no bytes), the loop never
 * reaches the wall-clock check above — race each read with this stall budget.
 */
const STREAM_STALL_MS = 120_000;

/** Waiting for HTTP response headers / connection (before body reader exists). */
const FETCH_HEADERS_MS = 55_000;

async function readChunkWithStallTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  stallMs: number
): Promise<ReadableStreamReadResult<Uint8Array>> {
  let stallId: ReturnType<typeof setTimeout> | undefined;
  const stall = new Promise<ReadableStreamReadResult<Uint8Array>>(
    (_, reject) => {
      stallId = setTimeout(() => {
        void reader.cancel().catch(() => {});
        reject(
          new Error(
            `Stream stalled — no data for ${Math.round(stallMs / 1000)}s. Try Refresh.`
          )
        );
      }, stallMs);
    }
  );
  try {
    return await Promise.race([reader.read(), stall]);
  } finally {
    if (stallId) clearTimeout(stallId);
  }
}

function backoffMs(attemptIndex: number): number {
  return 550 * (attemptIndex + 1) + Math.floor(Math.random() * 450);
}

type IncomingEvent =
  | {type:"mcp_dispatch"|"mcp_payload_usage";server:string;tool:string;callId:string;requestTokens?:number;responseTokens?:number}
  | {type:"brief_snapshot";text:string}
  | {type:"profile_snapshot";text:string}
  | {type:"provider_progress"|"provider_chunk"|"provider_reset";text:string}
  | { type: "text_delta"; text: string }
  | { type: "tool_use"; callId?: string; server: string; tool: string; input: unknown }
  | {
      type: "tool_result";
      callId?: string;
      durationMs?: number;
      server: string;
      tool: string;
      is_error?: boolean;
      preview: string;
      resultTokens?: number;
    }
  | {
      type: "iteration_usage";
      durationMs?:number;
      iteration: number;
      inputTokens: number;
      outputTokens: number;
      exact: boolean;
    }
  | { type: "error"; message: string }
  | { type: "thread_snapshot"; messages: AskThreadMessage[] }
  | { type: "inference_meta"; backend: InferenceBackend; model: string; endpoint?: string }
  | {
      type: "usage_meta";
      usage: {
        model: string;
        inputTokens: number;
        outputTokens: number;
        exact: boolean;
      };
    }
  | { type: "done" };

export function useAgentStream(): AgentStreamState {
  const [briefSnapshot,setBriefSnapshot] = useState("");
  const [progress,setProgress] = useState(""), [partial,setPartial] = useState("");
  const [narrative, setNarrative] = useState("");
  const [steps, setSteps] = useState<Step[]>([]);
  const [usage, setUsage] = useState<RunUsage | null>(null);
  const [iterationUsage, setIterationUsage] = useState<IterationUsage[]>([]);
  const [state, setState] = useState<AgentStreamState["state"]>("idle");
  const [error, setError] = useState<string | null>(null);
  const [inferenceMeta, setInferenceMeta] = useState<InferenceMeta | null>(
    null
  );
  const abortRef = useRef<AbortController | null>(null);
  // Which iteration the tool rows arriving now belong to. Set by each
  // iteration_usage event (which precedes that iteration's tool rows).
  const currentIterationRef = useRef(0);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBriefSnapshot("");
    setNarrative("");
    setSteps([]);
    setIterationUsage([]);
    setUsage(null);
    currentIterationRef.current = 0;
    setError(null);
    setInferenceMeta(null);
    setState("idle");
  }, []);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setInferenceMeta(null);
    setState("idle");
  }, []);

  const start = useCallback(
    async (
      url: string,
      body?: unknown,
      opts?: {
        description?: string;
        method?: "GET" | "POST";
        onProfileSnapshot?: (text: string) => void;
      onThreadSnapshot?: (messages: AskThreadMessage[]) => void;
        onUsage?: (u: {
          model: string;
          inputTokens: number;
          outputTokens: number;
          exact: boolean;
        }) => void;
      }
    ) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const report = observeTurn(url.split("?")[0] || url, ctrl.signal, opts?.description);
      setBriefSnapshot("");
    setNarrative("");setProgress("");setPartial("");
      setSteps([]);
      setIterationUsage([]);
      setUsage(null);
      currentIterationRef.current = 0;
      setError(null);
      setInferenceMeta(null);
      setState("streaming");

      const method = opts?.method ?? (body !== undefined ? "POST" : "GET");

      let res: Response | undefined;
      for (let attempt = 0; attempt < FETCH_MAX_ATTEMPTS; attempt++) {
        if (ctrl.signal.aborted) return;
        let headerTimer: ReturnType<typeof setTimeout> | undefined;
        let timedOutWaitingHeaders = false;
        try {
          headerTimer = setTimeout(() => {
            timedOutWaitingHeaders = true;
            ctrl.abort();
          }, FETCH_HEADERS_MS);
          res = await fetch(url, {
            method,
            headers:
              method === "POST"
                ? { "Content-Type": "application/json", "x-horizon-run":report.id }
                : {"x-horizon-run":report.id},
            body:
              method === "POST" && body !== undefined
                ? JSON.stringify(body)
                : undefined,
            signal: ctrl.signal,
          });
        } catch (e) {
          if (abortRef.current !== ctrl) return;
          if (ctrl.signal.aborted && timedOutWaitingHeaders) {
            setError(
              "Connection timed out waiting for response. Try Refresh."
            );
            report({ type: "error" });
            setState("error");
            return;
          }
          if (ctrl.signal.aborted) return;
          const retryable =
            attempt < FETCH_MAX_ATTEMPTS - 1 &&
            e instanceof TypeError &&
            /fetch|network|load failed|failed to fetch/i.test(
              e.message || String(e)
            );
          if (retryable) {
            await new Promise((r) => setTimeout(r, backoffMs(attempt)));
            continue;
          }
          setError(e instanceof Error ? e.message : String(e));
          report({ type: "error" });
          setState("error");
          return;
        } finally {
          if (headerTimer) clearTimeout(headerTimer);
        }

        if (res.ok && res.body) break;

        if (res.status === 401) {
          setError("Session expired. Visit /api/connect to reactivate.");
          report({ type: "error" });
          setState("error");
          return;
        }

        const canRetry =
          attempt < FETCH_MAX_ATTEMPTS - 1 &&
          RETRYABLE_STATUS.has(res.status);
        if (canRetry) {
          await new Promise((r) => setTimeout(r, backoffMs(attempt)));
          continue;
        }

        setError(
          res.status === 503 || res.status === 502
            ? `Request failed: ${res.status} (service busy — try Refresh)`
            : `Request failed: ${res.status}`
        );
        report({ type: "error" });
        setState("error");
        return;
      }

      if (!res?.ok || !res.body) {
        setError("Request failed: no response body");
        report({ type: "error" });
        setState("error");
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let sseReportedError = false;
      let streamTimedOut = false;
      const streamDeadline = Date.now() + STREAM_READ_DEADLINE_MS;

      const applyEvent = (msg: IncomingEvent) => {
        if (abortRef.current !== ctrl || ctrl.signal.aborted) return;
        if(msg.type === "brief_snapshot") setBriefSnapshot(msg.text);
        else if(msg.type === "profile_snapshot") opts?.onProfileSnapshot?.(msg.text);
        else if(msg.type === "provider_progress") setProgress(msg.text);
        else if(msg.type === "provider_chunk") setPartial(value => value + msg.text);
        else if(msg.type === "provider_reset") setPartial("");
        else if (msg.type === "text_delta") {
          setNarrative((prev) => prev + msg.text);
        } else if (msg.type === "iteration_usage") {
          // Marks the start of iteration N's tool rows; remember it so the
          // tool_use rows that follow are tagged with this iteration.
          currentIterationRef.current = msg.iteration;
          setIterationUsage((prev) => {
            const next = prev.filter((u) => u.iteration !== msg.iteration);
            next.push({
              iteration: msg.iteration,
              durationMs: msg.durationMs,
              inputTokens: msg.inputTokens,
              outputTokens: msg.outputTokens,
              exact: msg.exact,
            });
            next.sort((a, b) => a.iteration - b.iteration);
            return next;
          });
        } else if (msg.type === "tool_use") {
          setSteps((prev) => [
            ...prev,
            {
              server: msg.server,
              tool: msg.tool,
              callId: msg.callId,
              input: msg.input,
              status: "running",
              iteration: currentIterationRef.current || undefined,
            },
          ]);
        } else if (msg.type === "tool_result") {
          setSteps((prev) => {
            for (let i = prev.length - 1; i >= 0; i--) {
              const s = prev[i];
              if (
                s &&
                (!msg.callId || msg.callId === s.callId) &&
                s.server === msg.server &&
                s.tool === msg.tool &&
                s.status === "running"
              ) {
                const next = [...prev];
                next[i] = {
                  ...s,
                  status: msg.is_error ? "error" : "ok",
                  durationMs: msg.durationMs,
                preview: msg.preview,
                  resultTokens: msg.resultTokens,
                };
                return next;
              }
            }
            return [
              ...prev,
              {
                server: msg.server,
                tool: msg.tool,
                status: msg.is_error ? "error" : "ok",
                durationMs: msg.durationMs,
                preview: msg.preview,
                resultTokens: msg.resultTokens,
                iteration: currentIterationRef.current || undefined,
              },
            ];
          });
        } else if (msg.type === "error") {
          sseReportedError = true;
          setError(msg.message);
          report({ type: "error" });
          setState("error");
        } else if (msg.type === "thread_snapshot" && Array.isArray(msg.messages)) {
          opts?.onThreadSnapshot?.(msg.messages);
        } else if (msg.type === "inference_meta") {
          setInferenceMeta({ runId:report.id, backend: msg.backend, model: msg.model, endpoint: msg.endpoint });
        } else if (msg.type === "usage_meta") {
          setUsage(msg.usage);
          opts?.onUsage?.(msg.usage);
        }
      };

      try {
        while (true) {
          if (Date.now() > streamDeadline) {
            streamTimedOut = true;
            await reader.cancel().catch(() => {});
            ctrl.abort();
            break;
          }
          const { done, value } = await readChunkWithStallTimeout(
            reader,
            STREAM_STALL_MS
          );
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const frames = buf.split("\n\n");
          buf = frames.pop() ?? "";
          for (const frame of frames) {
            const line = frame.trim();
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (!payload) continue;
            let msg: IncomingEvent;
            try {
              msg = JSON.parse(payload) as IncomingEvent;
            } catch {
              continue;
            }
            report(msg);
            applyEvent(msg);
          }
        }
        if (abortRef.current !== ctrl) return;
        if (streamTimedOut) {
          setError(
            "Response timed out — the agent is taking too long. Try Refresh."
          );
          report({ type: "error" });
          setState("error");
        } else if (ctrl.signal.aborted) {
          return;
        } else if (!sseReportedError) {
          report({ type: "done" });
          setState("done");
        }
      } catch (e) {
        if (abortRef.current !== ctrl) return;
        if (!ctrl.signal.aborted) {
          setError(e instanceof Error ? e.message : String(e));
          report({ type: "error" });
          setState("error");
        }
      }
    },
    []
  );

  return {
    progress,partial,narrative,briefSnapshot,
    steps,
    iterationUsage,
    usage,
    state,
    error,
    inferenceMeta,
    toolCount: steps.length,
    start,
    cancel,
    reset,
  };
}
