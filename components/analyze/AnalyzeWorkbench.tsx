"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { AnalyzeBar, type AnalyzeBarRef } from "./AnalyzeBar";
import { AnalyzeFollowUps } from "./AnalyzeFollowUps";
import { AnalyzeTable } from "./AnalyzeTable";
import { ChartRenderer } from "./ChartRenderer";
import { MetricChips } from "./MetricChips";
import { getStarterQuestions } from "@/lib/analyze/modelStarterQuestions";
import { StarterQuestions } from "./StarterQuestions";
import {
  ANALYZE_ASK_BAR_FILL_EVENT,
  type AnalyzeAskBarFillDetail,
} from "./analyzeEvents";
import { AskDataTrace } from "@/components/ask-data/AskDataTrace";
import { MarkdownView } from "@/components/horizon/MarkdownView";
import { useSessionUsage } from "@/components/horizon/SessionUsageProvider";
import {
  useAnalyzeStream,
  type AnalyzeTable as AnalyzeTableType,
  type AnalyzeTraceStep,
} from "@/lib/client/useAnalyzeStream";
import type { ChartSpec } from "@/lib/analyze/chartTypes";
import { isChartType } from "@/lib/analyze/chartTypes";
import type { SemanticModelMetric } from "@/lib/analyze/types";
import { referencedMetricsFromText } from "@/lib/analyze/referencedMetrics";

type PersistedBlock = {
  type: string;
  [key: string]: unknown;
};

export type AnalyzeLatest = {
  question: string;
  content: PersistedBlock[];
  updatedAt: string;
};

export type AnalyzeWorkbenchProps = {
  modelId: string;
  /** Stable apiName of the SDM — drives per-model starter questions. */
  modelApiName: string;
  /** Named metrics on this SDM — used for T2-5 governance chips. */
  metrics: readonly SemanticModelMetric[];
  /** Persisted last-analysis from the server — null for first-time visit. */
  latest: AnalyzeLatest | null;
};

/**
 * Workbench body: the Ask bar, the live streaming area, and the
 * persisted last-turn rendering when no live turn is running. This
 * component is client-only because the stream hook needs to mount on
 * arrival.
 */
/**
 * A completed turn, held in local state so the transcript of the
 * current session grows as the banker asks multiple questions.
 * Persistence is still single-latest (Q-T2-3-b-detail = A); multi-turn
 * is per-page-view (Q-fix-2 = C — conversation feel without a history
 * schema).
 */
type FinishedTurn = {
  id: string;
  question: string;
  failed: boolean;
  narrative: string;
  trace: AnalyzeTraceStep[];
  iterationUsage: import("@/components/horizon/ReasoningTrail").IterationUsage[];
  tables: AnalyzeTableType[];
  charts: ChartSpec[];
};

export function AnalyzeWorkbench({
  modelId,
  modelApiName,
  metrics,
  latest,
}: AnalyzeWorkbenchProps) {
  const barRef = useRef<AnalyzeBarRef | null>(null);
  const stream = useAnalyzeStream();
  const { refresh: refreshUsage } = useSessionUsage();
  const scrollAnchor = useRef<HTMLDivElement>(null);
  const [activeQuestion, setActiveQuestion] = useState<string | null>(null);
  const [finishedTurns, setFinishedTurns] = useState<FinishedTurn[]>([]);

  const canvas = useRef<HTMLElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = canvas.current;
    const footer = dock.current;
    if (!host || !footer) return;
    const measure = () => {
      const rect = host.getBoundingClientRect();
      footer.style.left = rect.left + "px";
      footer.style.width = rect.width + "px";
      document.body.style.setProperty("--analyze-dock-height", footer.offsetHeight + "px");
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    observer.observe(footer);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      document.body.style.removeProperty("--analyze-dock-height");
    };
  }, []);
  const lastTurn = finishedTurns.at(-1);
  const fallback = getStarterQuestions(modelApiName).filter(q => q !== (activeQuestion || lastTurn?.question)).slice(0, 3);

  const isStreaming = stream.state === "streaming";
  const hasLiveTurn =
    stream.state !== "idle" ||
    stream.narrative.length > 0 ||
    stream.trace.length > 0 ||
    stream.tables.length > 0 ||
    stream.charts.length > 0;

  // When the current stream ends (done OR error), snapshot it into
  // finishedTurns so the next turn renders below instead of replacing
  // it. Snapshotting on "error" too ensures failed turns still show up
  // as part of the transcript — the banker sees what they asked + any
  // fallback narrative the agent yielded.
  useEffect(() => {
    if (stream.state !== "done" && stream.state !== "error") return;
    if (!activeQuestion) return;
    const snapshot: FinishedTurn = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      question: activeQuestion,
      failed: stream.state === "error",
      narrative: stream.narrative || stream.error || "",
      trace: [...stream.trace],
      iterationUsage: [...stream.iterationUsage],
      tables: [...stream.tables],
      charts: [...stream.charts],
    };
    setFinishedTurns((prev) => [...prev, snapshot]);
    setActiveQuestion(null);
    stream.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stream.state]);

  // Reconcile the token-spend panel when any analyze turn finishes — the
  // row was written server-side; pull the fresh session total so the dock
  // updates without waiting for a window-focus event. Separate from the
  // snapshot effect above (which early-returns when there's no active
  // question) so the refresh always fires.
  useEffect(() => {
    if (stream.state === "done" || stream.state === "error") refreshUsage();
  }, [stream.state, refreshUsage]);

  useEffect(() => {
    const transcript = scrollAnchor.current?.parentElement;
    if (transcript) transcript.scrollTop = transcript.scrollHeight;
  }, [
    stream.narrative,
    stream.trace.length,
    stream.tables.length,
    stream.charts.length,
    finishedTurns.length,
  ]);

  // Listen for "fill the Ask bar" events from the named-metric pills
  // at the top of the page (outside this component's render tree).
  // Named pills dispatch; the bar ref handles the setValue + focus.
  useEffect(() => {
    function onFill(e: Event) {
      const detail = (e as CustomEvent<AnalyzeAskBarFillDetail>).detail;
      if (!detail?.value) return;
      barRef.current?.setValue(detail.value);
    }
    window.addEventListener(ANALYZE_ASK_BAR_FILL_EVENT, onFill);
    return () =>
      window.removeEventListener(ANALYZE_ASK_BAR_FILL_EVENT, onFill);
  }, []);

  async function handleSubmit(question: string) {
    setActiveQuestion(question);
    // Send prior turns so Kimi can resolve pronouns / follow-ups like
    // "make it into a bar chart". The server caps to last 3 for
    // context-window safety. Without this, the agent is stateless and
    // every question is evaluated in isolation.
    const priorTurns = finishedTurns.map((t) => ({
      userQuestion: t.question,
      assistantText: t.narrative,
    }));
    await stream.submit(modelId, question, priorTurns);
  }

  function handleCancel() {
    stream.cancel();
  }

  // Render strategy:
  // - If the banker has never touched this model this session AND
  //   there are no finished turns, show the persisted `latest` from
  //   the server at the top (so refreshes/reloads still show history).
  // - Once any finished turn exists, the persisted latest is hidden
  //   (its content is already represented by the first finished turn
  //   if it came from this session, or was superseded by a new turn).
  // - Finished turns render above; live turn renders below if
  //   streaming; Ask bar + starters anchor the bottom.
  const showPersisted = finishedTurns.length === 0 && !hasLiveTurn && !!latest;

  return (
    <section ref={canvas} className="ask-canvas analyze-canvas" aria-label="Model conversation">
      {finishedTurns.length === 0 && !hasLiveTurn && (
        <StarterQuestions apiName={modelApiName} onPick={(q) => barRef.current?.setValue(q)} disabled={isStreaming}/>
      )}
      <section className="thread-messages" aria-label="Conversation history">
        {showPersisted && latest && (
          <PersistedAnalysis
            latest={latest}
            modelId={modelId}
            metrics={metrics}
          />
        )}

        {finishedTurns.map((turn) => (
          <FinishedTurnView
            key={turn.id}
            turn={turn}
            modelId={modelId}
            metrics={metrics}
          />
        ))}

        {hasLiveTurn && (
          <LiveTurn
            stream={stream}
            question={activeQuestion}
            modelId={modelId}
            metrics={metrics}
          />
        )}

        <div ref={scrollAnchor} />
      </section>

      <div ref={dock} className="analyze-dock">
      {(lastTurn || activeQuestion) && (
        <AnalyzeFollowUps
          key={lastTurn?.id ?? "first-turn"}
          question={lastTurn?.question ?? ""}
          assistantText={lastTurn?.failed ? "" : lastTurn?.narrative ?? ""}
          fallback={fallback}
          priorTurns={finishedTurns.slice(0, -1).map((t) => ({
            userQuestion: t.question,
            assistantText: t.narrative,
          }))}
          onPick={(q) => barRef.current?.setValue(q)}
          disabled={isStreaming}
        />
      )}

      <section className="thread-composer">
        <AnalyzeBar
          innerRef={barRef}
          onSubmit={handleSubmit}
          onCancel={handleCancel}
          disabled={isStreaming}
          streaming={isStreaming}
        />
      </section>
      </div>
    </section>
  );
}

/**
 * Single component that renders everything produced by the live
 * stream. Isolates the live-view render logic so it isn't entangled
 * with the persisted-view path.
 */
function LiveTurn({
  stream,
  question,
  modelId,
  metrics,
}: {
  stream: ReturnType<typeof useAnalyzeStream>;
  question: string | null;
  modelId: string;
  metrics: readonly SemanticModelMetric[];
}) {
  const isStreaming = stream.state === "streaming";
  const hasNarrative = stream.narrative.length > 0;
  const hasTrace = stream.trace.length > 0 || stream.iterationUsage.length > 0;

  // Cross-reference metrics against the live narrative. Chips only
  // render once the stream has completed — during streaming the
  // narrative is still being appended and the referenced list would
  // flicker as new metric names land.
  const referenced =
    !isStreaming && hasNarrative
      ? referencedMetricsFromText(stream.narrative, metrics)
      : [];

  return (
    <>
      {question && <QuestionEcho question={question} />}

      {hasTrace && (
        <AskDataTrace component="Analyze"
          steps={stream.trace as AnalyzeTraceStep[]}
          iterationUsage={stream.iterationUsage}
          defaultOpen={false}
        />
      )}

      {isStreaming && !hasNarrative && !hasTrace && (
        <div className="text-[13px] text-text-muted">
          Analyzing through Concierge…
        </div>
      )}

      {hasNarrative && (
        <div className="answer-bubble">
          <MarkdownView source={stream.narrative} />
          {isStreaming && (
            <span
              className={cn(
                "ml-0.5 inline-block h-[14px] w-[2px] translate-y-[2px] animate-pulse bg-accent"
              )}
            />
          )}
        </div>
      )}

      <AnalysisResult charts={stream.charts} tables={stream.tables}/>

      {referenced.length > 0 && (
        <MetricChips modelId={modelId} metrics={referenced} />
      )}

      {stream.state === "error" && stream.error && (
        <div className="rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-[13px] text-danger/90">
          {stream.error}
        </div>
      )}
    </>
  );
}

/**
 * A previously-completed turn in this page session. Same shape as
 * LiveTurn but without the streaming cursor or "Analyzing…" placeholder.
 */
function FinishedTurnView({
  turn,
  modelId,
  metrics,
}: {
  turn: FinishedTurn;
  modelId: string;
  metrics: readonly SemanticModelMetric[];
}) {
  const referenced = turn.narrative
    ? referencedMetricsFromText(turn.narrative, metrics)
    : [];

  return (
    <div className="flex max-w-full flex-col gap-4">
      <QuestionEcho question={turn.question} />

      {(turn.trace.length > 0 || turn.iterationUsage.length > 0) && (
        <AskDataTrace component="Analyze"
          iterationUsage={turn.iterationUsage} steps={turn.trace as AnalyzeTraceStep[]}
          defaultOpen={false}
        />
      )}

      {turn.narrative && (
        <div className="answer-bubble">
          <MarkdownView source={turn.narrative} />
        </div>
      )}

      <AnalysisResult charts={turn.charts} tables={turn.tables}/>

      {referenced.length > 0 && (
        <MetricChips modelId={modelId} metrics={referenced} />
      )}
    </div>
  );
}

function PersistedAnalysis({
  latest,
  modelId,
  metrics,
}: {
  latest: AnalyzeLatest;
  modelId: string;
  metrics: readonly SemanticModelMetric[];
}) {
  const narrative = flattenText(latest.content);
  const trace = extractTrace(latest.content);
  const tables = extractTables(latest.content);
  const charts = extractCharts(latest.content);
  const referenced = narrative
    ? referencedMetricsFromText(narrative, metrics)
    : [];

  if (
    !narrative &&
    trace.length === 0 &&
    tables.length === 0 &&
    charts.length === 0
  )
    return null;

  return (
    <div className="flex max-w-full flex-col gap-4">
      <div className="text-[11px] uppercase tracking-[0.18em] text-text-muted">
        Last analysis
      </div>

      {latest.question && <QuestionEcho question={latest.question} />}

      {trace.length > 0 && (
        <AskDataTrace component="Analyze"
          steps={trace as AnalyzeTraceStep[]}
          defaultOpen={false}
        />
      )}

      {narrative && (
        <div className="answer-bubble">
          <MarkdownView source={narrative} />
        </div>
      )}

      <AnalysisResult charts={charts} tables={tables}/>

      {referenced.length > 0 && (
        <MetricChips modelId={modelId} metrics={referenced} />
      )}
    </div>
  );
}

/**
 * Echoes the banker's question above the response. Styled as a right-
 * aligned bubble so it reads as "what the banker said" — same pattern
 * Ask My Data uses for user messages.
 */
function QuestionEcho({ question }: { question: string }) {
  return (
    <div className="flex justify-end">
      <div className="question-bubble">
        {question}
      </div>
    </div>
  );
}

// ─── helpers ─────────────────────────────────────────────────────────────

function flattenText(blocks: PersistedBlock[]): string {
  const parts: string[] = [];
  for (const b of blocks) {
    if (b && b.type === "text" && typeof b.text === "string") {
      parts.push(b.text as string);
    }
  }
  return parts.join("\n").trim();
}

function extractTrace(blocks: PersistedBlock[]): AnalyzeTraceStep[] {
  const uses = new Map<string, PersistedBlock>();
  const results = new Map<string, PersistedBlock>();
  for (const b of blocks) {
    if (b.type === "tool_use" && typeof b.id === "string") uses.set(b.id, b);
    if (b.type === "tool_result" && typeof b.tool_use_id === "string")
      results.set(b.tool_use_id as string, b);
  }
  const out: AnalyzeTraceStep[] = [];
  for (const [id, use] of uses) {
    const result = results.get(id);
    const name = (use.name as string) ?? "unknown";
    const input = use.input ?? {};
    out.push({
      callId: id,
      name,
      input,
      status: result ? (result.is_error ? "error" : "done") : "done",
      preview:
        result && typeof result.content === "string"
          ? (result.content as string).slice(0, 200)
          : undefined,
    });
  }
  return out;
}

function extractTables(blocks: PersistedBlock[]): AnalyzeTableType[] {
  const out: AnalyzeTableType[] = [];
  for (const b of blocks) {
    if (b.type !== "table_fallback") continue;
    const columns = Array.isArray(b.columns)
      ? (b.columns as unknown[]).filter((c): c is string => typeof c === "string")
      : [];
    const rows = Array.isArray(b.rows)
      ? (b.rows as Array<Record<string, unknown>>)
      : [];
    if (columns.length === 0 || rows.length === 0) continue;
    out.push({
      columns,
      rows,
      caption: typeof b.caption === "string" ? b.caption : undefined,
    });
  }
  return out;
}

function extractCharts(blocks: PersistedBlock[]): ChartSpec[] {
  const out: ChartSpec[] = [];
  for (const b of blocks) {
    if (b.type !== "chart_spec") continue;
    const spec = b.spec as unknown;
    if (!spec || typeof spec !== "object") continue;
    const obj = spec as Record<string, unknown>;
    if (!isChartType(obj.type)) continue;
    const props = obj.props as Record<string, unknown> | undefined;
    if (!props || !Array.isArray(props.data)) continue;
    // Trust persisted specs — they've already passed validateChartSpec.
    out.push(spec as ChartSpec);
  }
  return out;
}


function AnalysisResult({ charts, tables }: { charts:ChartSpec[]; tables:AnalyzeTableType[] }) {
  const [showRows,setShowRows] = useState(false);
  const sources = tables.length ? tables : charts.filter(chart => chart.props.data?.length).map(chart => ({
    caption:chart.title,
    columns:Array.from(new Set(chart.props.data.flatMap(row=>Object.keys(row)))),
    rows:chart.props.data,
  }));
  if (!charts.length && !sources.length) return null;
  return <section>
    {charts.length>0 && sources.length>0 && <div className="actions"><button type="button" aria-pressed={showRows} onClick={()=>setShowRows(!showRows)}>{showRows?"Show chart":"Show data table"}</button></div>}
    {charts.length && !showRows ? charts.map((chart,i)=><ChartRenderer key={i} spec={chart}/>) : sources.map((table,i)=><AnalyzeTable key={i} table={table}/>)}
  </section>;
}
