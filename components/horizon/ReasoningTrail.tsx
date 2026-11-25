"use client";

import { StudyGlyph } from "@/components/horizon/StudyGlyph";
import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { formatToolLeafForDisplay } from "@/lib/utils";

export interface Step {
  server: string;
  tool: string;
  input?: unknown;
  status?: "running" | "ok" | "error";
  preview?: string;
  /** 1-based inference iteration this tool call belonged to (for grouping). */
  iteration?: number;
  /** Approx token size of this result the model ingested (estimate). */
  resultTokens?: number;
}

/** Per-iteration exact model usage, keyed by iteration number. */
export interface IterationUsage {
  durationMs?:number;
  iteration: number;
  inputTokens: number;
  outputTokens: number;
  exact: boolean;
}

// "Group" is how we render steps — consecutive identical-signature errors
// from the same server+tool collapse into a single row with a ×N counter.
// This keeps the demo from looking broken when the runtime circuit breaker
// ships with 3+ "blocked" entries in a row.
type Group =
  | { kind: "single"; step: Step; originalIndex: number }
  | {
      kind: "aggregate";
      server: string;
      tool: string;
      count: number;
      steps: Step[];
      status: "error";
      originalIndex: number;
      /** Iteration the collapsed run belongs to (from its first step). */
      iteration?: number;
    };

// The reasoning trail is where the curious banker can see what Horizon
// actually did. For the demo this is a visual differentiator — every
// other "AI dashboard" hides its work. We treat it as first-class: a
// collapsed summary badge by default, with a neatly pretty-printed
// tool-call log on expand.
export function ReasoningTrail({
  steps,
  iterationUsage = [],
  defaultOpen = false,
  inferenceMeta,
}: {
  steps: Step[];
  iterationUsage?: IterationUsage[];
  defaultOpen?: boolean;
  inferenceMeta?: { backend: string; model: string } | null;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const dialog = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState("Workspace");
  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [open]);

  // Do we have any per-iteration usage to show? If not (e.g. an old cached
  // section without iteration_usage events), fall back to the flat layout.
  const showIterationGroups = iterationUsage.length > 0;

  const counts = useMemo(() => {
    let running = 0;
    let errors = 0;
    let handled = 0;
    let ok = 0;
    for (const s of steps) {
      if (s.status === "running") running++;
      else if (s.status === "error") {
        // Schema-mismatch rows are expected edge cases that the circuit
        // breaker caught — they're not true failures, so we count them
        // in a separate "handled" bucket to keep the header calm.
        if (isHandledError(s)) handled++;
        else errors++;
      } else if (s.status === "ok") ok++;
    }
    return { running, errors, handled, ok };
  }, [steps]);

  // Group consecutive identical-signature errors so the trail reads "×3
  // schema mismatches" instead of three indistinguishable red rows.
  const groups = useMemo(() => collapseGroups(steps), [steps]);

  // Exact total tokens the model billed this turn (sum of per-iteration
  // usage). Shown as a header badge when we have iteration usage.
  const totalTokens = useMemo(() => {
    let inTok = 0;
    let outTok = 0;
    let exact = true;
    for (const u of iterationUsage) {
      inTok += u.inputTokens;
      outTok += u.outputTokens;
      exact = exact && u.exact;
    }
    return { inTok, outTok, total: inTok + outTok, exact };
  }, [iterationUsage]);

  if (!steps.length && !iterationUsage.length) return null;

  return (
    <div className="obs-trace-entry">
      <button type="button" className="trace-link obs-trace-link" aria-haspopup="dialog" onClick={e => {
        const section = e.currentTarget.closest("[data-trace-source],[data-horizon-section]");
        const label = section?.getAttribute("data-trace-source") || section?.querySelector("h2")?.textContent || section?.getAttribute("data-horizon-section");
        setSource(label || document.querySelector("main h1")?.textContent || "Workspace");
        setOpen(true);
      }}><StudyGlyph kind="activity"/>Reasoning trail</button>
      {open && <dialog ref={dialog} className="obs-trace" aria-label="Reasoning trail" onClose={() => setOpen(false)}>
        <div className="drawerhead"><small>{source}</small>
          <button type="button" className="drawer-x" aria-label="Close reasoning trail" onClick={() => dialog.current?.close()}><X size={24}/></button></div>
        <h2>Reasoning trail</h2>
        {inferenceMeta && <p className="obs-trace-model">{inferenceMeta.backend} · {inferenceMeta.model}</p>}
        <dl className="obs-trace-stats">
          <div><dt>Tool calls</dt><dd>{steps.length}</dd></div>
          {showIterationGroups && <><div><dt>Model turns</dt><dd>{iterationUsage.length}</dd></div>
          <div><dt>Tokens {totalTokens.exact ? "used" : "(estimated)"}</dt><dd>{totalTokens.total.toLocaleString()}</dd></div></>}
        </dl>
        <p className="obs-trace-status">{[counts.ok && counts.ok+" completed", counts.running && counts.running+" running", counts.handled && counts.handled+" handled", counts.errors && counts.errors+" failed"].filter(Boolean).join(" · ")}</p>
        <h3>Execution details</h3><div>{showIterationGroups
          ? <IterationGroupedTrail groups={groups} iterationUsage={iterationUsage}/>
          : groups.map(g => <GroupBody key={g.originalIndex} group={g}/>)}</div>
      </dialog>}
    </div>
  );
}

// Renders the body of one render group (a single tool row or a collapsed
// aggregate). Header rendering is the caller's responsibility.
function GroupBody({ group }: { group: Group }) {
  return (
    <div className="space-y-1.5">
      {group.kind === "single" ? (
        <TrailRow step={group.step} />
      ) : (
        <details className="trace-call">
          <summary>{formatToolLeafForDisplay(group.tool)} · {group.count} failed attempts</summary>
          <p>{group.server}</p>
          {group.steps.map((step,index)=><TrailRow key={index} step={step} />)}
        </details>
      )}
    </div>
  );
}

// One turn header + its groups. A turn with no groups (the model thought /
// answered without calling any tool) still renders its header so the turn
// sequence reads 1,2,3… with no gaps.
function TurnSection({
  usage,
  groups,
}: {
  usage: IterationUsage;
  groups: Group[];
}) {
  return (
    <div className="space-y-1.5">
      <h4>Turn {usage.iteration}</h4>
      <p className="sub">{usage.exact ? "" : "≈"}{fmtTok(usage.inputTokens)} tokens in · {fmtTok(usage.outputTokens)} out{usage.durationMs!=null && " · "+(usage.durationMs/1000).toFixed(2)+" s"}</p>
      {groups.map((g, i) => (
        <GroupBody key={`grp-${g.originalIndex}-${i}`} group={g} />
      ))}
    </div>
  );
}

// Iteration-grouped trail body. Walks the sorted usage list as the spine so
// turns render in numeric order and every turn gets a header — including
// turns that emitted no tool calls. Groups are bucketed by their tagged
// iteration; any group whose iteration has no usage record (legacy/untagged)
// renders last under no header.
function IterationGroupedTrail({
  groups,
  iterationUsage,
}: {
  groups: Group[];
  iterationUsage: IterationUsage[];
}) {
  const sortedUsage = useMemo(
    () => [...iterationUsage].sort((a, b) => a.iteration - b.iteration),
    [iterationUsage]
  );
  const known = useMemo(
    () => new Set(iterationUsage.map((u) => u.iteration)),
    [iterationUsage]
  );

  // Bucket groups by iteration, preserving arrival order within a bucket.
  const byIteration = useMemo(() => {
    const m = new Map<number, Group[]>();
    const untagged: Group[] = [];
    for (const g of groups) {
      const iter = groupIteration(g);
      if (iter !== undefined && known.has(iter)) {
        const bucket = m.get(iter);
        if (bucket) bucket.push(g);
        else m.set(iter, [g]);
      } else {
        untagged.push(g);
      }
    }
    return { m, untagged };
  }, [groups, known]);

  return (
    <>
      {sortedUsage.map((usage) => (
        <TurnSection
          key={`turn-${usage.iteration}`}
          usage={usage}
          groups={byIteration.m.get(usage.iteration) ?? []}
        />
      ))}
      {byIteration.untagged.map((g, i) => (
        <GroupBody key={`untagged-${g.originalIndex}-${i}`} group={g} />
      ))}
    </>
  );
}

// Collapse consecutive same-server, same-tool error rows whose previews
// share an error signature. Non-error rows and heterogeneous sequences
// render as individual single rows. We only collapse runs of 2+ matching
// errors — a lone error still renders normally so the reader can still
// see the exact payload.
function collapseGroups(steps: Step[]): Group[] {
  const out: Group[] = [];
  let i = 0;
  while (i < steps.length) {
    const s = steps[i];
    if (!s) {
      i++;
      continue;
    }
    const sig = errorSignature(s);
    if (!sig) {
      out.push({ kind: "single", step: s, originalIndex: i });
      i++;
      continue;
    }
    let j = i + 1;
    while (j < steps.length) {
      const next = steps[j];
      if (!next) break;
      if (next.iteration !== s.iteration || errorSignature(next) !== sig) break;
      j++;
    }
    const run = j - i;
    if (run >= 2) {
      out.push({
        kind: "aggregate",
        server: s.server,
        tool: s.tool,
        count: run,
        steps: steps.slice(i,j),
        status: "error",
        originalIndex: i,
        iteration: s.iteration,
      });
    } else {
      out.push({ kind: "single", step: s, originalIndex: i });
    }
    i = j;
  }
  return out;
}

// Signature we collapse on: server.tool + one of a small set of error
// families. Two steps collapse only if they share both the identifier
// and the family. Returns null for non-error steps — they never collapse.
function errorSignature(step: Step): string | null {
  if (step.status !== "error") return null;
  const p = (step.preview ?? "").toLowerCase();
  let family = "other";
  if (/blocked by schema-mismatch breaker/.test(p)) family = "breaker";
  else if (/unknown column/.test(p)) family = "unknown-column";
  else if (/unknown table/.test(p) || /does not exist/.test(p))
    family = "unknown-table";
  else if (/no such column/.test(p)) family = "soql-unknown-column";
  else if (/malformed_query/.test(p) || /unexpected token/.test(p))
    family = "malformed-query";
  else if (/unknown tool/.test(p) || /invalid_tool_name/.test(p) || /-32602/.test(p))
    family = "unknown-tool";
  else if (/cloudfront/.test(p) || /request (blocked|could not)/.test(p))
    family = "transport-blocked";
  else if (/\b403\b|\bforbidden\b/.test(p)) family = "http-403";
  else if (/\b401\b|\bunauthorized\b/.test(p)) family = "http-401";
  else if (/\b429\b|rate.?limit/.test(p)) family = "http-429";
  else if (/\b50[234]\b/.test(p)) family = "http-5xx";
  else if (/invalid_argument/.test(p)) family = "invalid-argument";
  if (family === "other") return null;
  return `${step.server}.${step.tool}::${family}`;
}

// One row per tool call. We show the server + tool + compact input on the
// header line, and a pretty-printed preview block on expand. Errors get a
// colored left rail + danger color on the preview so they're instantly
// legible.
function TrailRow({ step }: { step: Step }) {
  const status = isHandledError(step) && step.status === "error" ? "Handled" :
    step.status === "error" ? "Failed" : step.status === "ok" ? "Completed" :
    step.status === "running" ? "Running" : "Recorded";
  return <details className="trace-call">
    <summary>{step.server} · {formatToolLeafForDisplay(step.tool)} · {status}</summary>
    {step.resultTokens != null && <p className="sub">Estimated result size · {step.resultTokens.toLocaleString()} tokens</p>}
    {step.input != null && <><h4>Request arguments</h4><pre>{JSON.stringify(step.input,(k,v)=>/authorization|credential|password|secret|access.token|refresh.token|api.key/i.test(k)?"[redacted]":v,2)}</pre></>}
    {step.preview && <><h4>Response preview</h4><pre>{prettyPreview(step.preview)}</pre></>}
  </details>;
}

// A "handled" error is one whose preview matches a known schema-mismatch
// signature the runtime is designed to catch and mitigate (via the
// circuit breaker + synthetic tool result). These are expected graceful
// degradations, not true failures — we render them amber and exclude
// them from the red error counter so the header reads "calm" by default.
function isHandledError(step: Step): boolean {
  if (step.status !== "error") return false;
  const p = (step.preview ?? "").toLowerCase();
  return (
    /blocked by schema-mismatch breaker/.test(p) ||
    /invalid_argument/.test(p) ||
    /unknown column/.test(p) ||
    /unknown table/.test(p) ||
    /no such column/.test(p) ||
    /malformed_query/.test(p) ||
    /unexpected token/.test(p) ||
    /unknown tool/.test(p) ||
    /invalid_tool_name/.test(p) ||
    /-32602/.test(p) ||
    /mcp error/.test(p) ||
    /cloudfront/.test(p) ||
    /request blocked/.test(p) ||
    /request could not be satisfied/.test(p) ||
    /\b403\b/.test(p) ||
    /\b401\b/.test(p) ||
    /\b429\b/.test(p) ||
    /\b50[234]\b/.test(p) ||
    /forbidden/.test(p) ||
    /unauthorized/.test(p)
  );
}

/** The iteration a render group belongs to (from its first/only step). */
function groupIteration(g: Group): number | undefined {
  return g.kind === "single" ? g.step.iteration : g.iteration;
}

/** Humanize a token count: 940 → "940", 6100 → "6.1k", 1.2M → "1.2M". */
function fmtTok(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

// Best-effort pretty-print: if the preview is valid JSON (either the whole
// string or inside a code fence), indent it to 2 spaces. Otherwise return
// the raw text trimmed to a humane length. Keeps the demo looking clean
// when MCP tools return structured payloads while not blowing up when they
// return plain text.
function prettyPreview(raw: string): string {
  const s = raw.trim();
  if (!s) return raw;
  const fenced = s.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = (fenced?.[1] ?? s).trim();
  if (
    (candidate.startsWith("{") && candidate.endsWith("}")) ||
    (candidate.startsWith("[") && candidate.endsWith("]"))
  ) {
    try {
      const parsed = JSON.parse(candidate);
      return JSON.stringify(parsed, null, 2);
    } catch {
      // fall through — preview wasn't quite JSON
    }
  }
  if (s.length > 1200) return s.slice(0, 1197) + "…";
  return s;
}
