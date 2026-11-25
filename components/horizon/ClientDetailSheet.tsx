"use client";
import {createPortal} from "react-dom";

import { useCallback, useEffect, useMemo, useState } from "react";
import { dispatchHorizonFocusClient } from "@/lib/client/horizonEvents";
import { dispatchAction } from "@/lib/client/actions/registry";
import { ArrowDownRight, ArrowUpRight, Check, Loader2, Minus, X } from "lucide-react";
import { useAgentStream } from "@/lib/client/useAgentStream";
import { tryParseJson } from "@/lib/client/jsonStream";
import {
  readCachedClientDetail,
  writeCachedClientDetail,
} from "@/lib/client/clientDetailCache";
import { cn, plainText } from "@/lib/utils";
import { InferenceModelBadge } from "./InferenceModelBadge";
import { ReasoningTrail } from "./ReasoningTrail";
import { TextWithSalesforceIds } from "./TextWithSalesforceIds";
import { BriefRichText } from "./BriefRichText";
import { useSfInstanceUrl } from "./SfInstanceProvider";
import {
  inferSalesforceObjectFromId,
  lightningRecordViewUrl,
} from "@/lib/salesforce/recordLink";
import type { DraftAction, McpServerName } from "@/types/horizon";
import {
  extractRecordIdFromActionResult,
  type DraftCardStatus,
} from "@/components/horizon/DraftActionCard";

function RecordNameLink({
  id,
  label,
  base,
  className,
}: {
  id: string;
  label: string;
  base: string | null;
  className?: string;
}) {
  const href =
    base && inferSalesforceObjectFromId(id)
      ? lightningRecordViewUrl(base, id)
      : null;
  if (!href) {
    return <span className={cn("text-text", className)}>{label}</span>;
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "text-[0.95em] text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent",
        className
      )}
    >
      {label}
    </a>
  );
}

// ClientDetailSheet opens from the Priority Queue. It streams /api/client/[id]
// live so the banker sees MCP activity immediately; when the JSON object
// closes mid-stream we render the 360° view. Escape closes it.
interface ClientDetail {
  client_id: string;
  name: string;
  summary: string;
  profile: {
    segment: string | null;
    relationship_since: string | null;
    total_aum: string | null;
  };
  opportunities: Array<{
    id: string;
    name: string;
    stage: string;
    amount?: string;
    close_date?: string;
  }>;
  tasks: Array<{
    id: string;
    subject: string;
    status: string;
    due_date?: string;
  }>;
  cases: Array<{
    id: string;
    subject: string;
    status: string;
    priority?: string;
  }>;
  signals: Array<{
    kind: string;
    summary: string;
    severity: "low" | "med" | "high";
    source: McpServerName;
  }>;
  kpis: Array<{
    label: string;
    value: string;
    delta: string;
    direction: "up" | "down" | "flat";
  }>;
  recommended_actions: Array<{
    kind: "task" | "email" | "update" | "call";
    title: string;
    rationale: string;
  }>;
}

function targetObjectForDraft(clientId: string): DraftAction["target_object"] {
  const o = inferSalesforceObjectFromId(clientId);
  if (
    o === "Account" ||
    o === "Contact" ||
    o === "Opportunity" ||
    o === "Task" ||
    o === "Case"
  ) {
    return o;
  }
  return "Account";
}

/** Same payload shape as pre-drafted actions — POST `/api/actions` executes via MCP. */
function draftFromRecommendation(
  a: ClientDetail["recommended_actions"][number],
  clientId: string,
  index: number
): DraftAction {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? `sheet-rec-${crypto.randomUUID()}`
      : `sheet-rec-${clientId}-${index}-${Date.now()}`;
  const title = plainText(a.title as unknown).trim() || "Recommended action";
  return {
    id,
    kind: a.kind,
    title: title.slice(0, 500),
    body: plainText(a.rationale as unknown).trim().slice(0, 12000),
    target_object: targetObjectForDraft(clientId),
    target_id: clientId,
    confidence: 82,
  };
}

function SheetRecommendedActionRow({
  action,
  index,
  clientId,
  sheetAccountId,
  clientName,
  base,
}: {
  action: ClientDetail["recommended_actions"][number];
  index: number;
  clientId: string;
  sheetAccountId: string;
  clientName?: string;
  base: string | null;
}) {
  const [status, setStatus] = useState<DraftCardStatus>({ kind: "idle" });
  const draft = useMemo(
    () => draftFromRecommendation(action, clientId, index),
    [action, clientId, index]
  );

  const run = useCallback(async () => {
    setStatus({ kind: "executing" });
    try {
      const res = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: draft }),
      });
      const json = (await res.json().catch(() => null)) as {
        result?: string;
        error?: string;
      } | null;
      if (!res.ok) {
        setStatus({
          kind: "error",
          message: json?.error ?? `Execute failed (${res.status})`,
        });
        return;
      }
      const recordId = extractRecordIdFromActionResult(json?.result ?? "");
      setStatus({
        kind: "done",
        recordId,
        message: json?.result ?? "",
      });
    } catch (e) {
      setStatus({
        kind: "error",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }, [draft]);

  const createdHref =
    status.kind === "done" &&
    status.recordId &&
    base &&
    inferSalesforceObjectFromId(status.recordId)
      ? lightningRecordViewUrl(base, status.recordId)
      : null;

  return (
    <li className="relative overflow-hidden rounded-xl border border-accent/25 bg-accent/5 px-4 py-3 transition hover:border-accent/45">
      <div className="pointer-events-none absolute inset-0 bg-card-sheen opacity-60" aria-hidden />
      <div className="relative space-y-3">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.14em] text-accent">
            <span>{action.kind}</span>
          </div>
          <div className="mt-1 text-[14px] font-medium text-text">
            <BriefRichText
              text={action.title}
              clientId={sheetAccountId}
              clientName={clientName}
              linkClassName="font-medium"
              probeCoListedNames
            />
          </div>
          <div className="mt-1 text-[12px] text-text-muted">
            <BriefRichText
              text={action.rationale}
              clientId={sheetAccountId}
              clientName={clientName}
              probeCoListedNames
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-soft/60 pt-3">
          {status.kind === "idle" && (
            <button
              type="button"
              onClick={() => void run()}
              className="group/approve relative flex min-h-[44px] items-center justify-center gap-2 overflow-hidden rounded-md bg-accent-sheen px-4 py-2 text-[12px] font-medium text-bg shadow-glow transition hover:shadow-glow-2 md:min-h-0"
            >
              <Check size={12} strokeWidth={2.6} />
              Approve &amp; run in Salesforce
              <span className="sheen-overlay" aria-hidden />
            </button>
          )}
          {status.kind === "executing" && (
            <span className="flex items-center gap-2 text-[12px] text-text-muted">
              <Loader2 size={12} className="animate-spin text-accent" />
              Writing through salesforce_crm…
            </span>
          )}
          {status.kind === "done" && (
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-emerald-300">
              <span className="flex items-center gap-1.5">
                <Check size={12} />
                Executed in Salesforce
              </span>
              {createdHref && (
                <a
                  href={createdHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-md border border-emerald-400/40 px-2 py-1 text-[11px] text-emerald-200/90 underline-offset-2 hover:border-emerald-400/70"
                >
                  Open record
                </a>
              )}
            </div>
          )}
          {status.kind === "error" && (
            <div className="flex items-center gap-2 text-[12px] text-red-300">
              <X size={12} />
              {status.message}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

export function ClientDetailSheet({
  clientId,
  clientName,
  onClose,
}: {
  clientId: string;
  clientName?: string;
  onClose: () => void;
}) {
  const base = useSfInstanceUrl();
  const recordHref =
    base && inferSalesforceObjectFromId(clientId)
      ? lightningRecordViewUrl(base, clientId)
      : null;
  const {
    narrative: liveNarrative,
    steps: liveSteps,
    iterationUsage: liveIterationUsage,
    state: liveState,
    error,
    inferenceMeta: liveInferenceMeta,
    start,
  } = useAgentStream();

  // Cache-aware data layer. On open, check sessionStorage first — if we
  // already streamed this client this session, render from cache and
  // skip the network round-trip entirely. Otherwise stream live, then
  // snapshot on completion so the next open is instant. The cache is
  // session-scoped (cleared on tab close / sign-out).
  const [cached, setCached] = useState(() => readCachedClientDetail(clientId));
  // Re-check when clientId changes (sheet remounted for a different client).
  useEffect(() => {
    setCached(readCachedClientDetail(clientId));
  }, [clientId]);

  useEffect(() => {
    if (cached) return; // cache hit — skip the stream
    const url = clientName
      ? `/api/client/${encodeURIComponent(clientId)}?name=${encodeURIComponent(clientName)}`
      : `/api/client/${encodeURIComponent(clientId)}`;
    start(url, undefined, { method: "GET" }).catch(() => {});
  }, [clientId, clientName, start, cached]);

  // Snapshot to cache when the live stream completes successfully and we
  // have parseable JSON. We require successful parse because a half-baked
  // narrative would render broken on the next open. Also persist the
  // reasoning trail steps so the demo's trust-layer beat still works on
  // cache hits.
  useEffect(() => {
    if (cached) return;
    if (liveState !== "done") return;
    const parsed = tryParseJson<ClientDetail>(liveNarrative);
    if (!parsed) return;
    writeCachedClientDetail({
      clientId,
      narrative: liveNarrative,
      steps: liveSteps,
      inferenceMeta: liveInferenceMeta,
      cachedAt: new Date().toISOString(),
    });
    // Update local state so subsequent renders read from the cache path
    // — keeps the source of truth single after completion.
    setCached({
      clientId,
      narrative: liveNarrative,
      steps: liveSteps,
      inferenceMeta: liveInferenceMeta,
      cachedAt: new Date().toISOString(),
    });
  }, [
    cached,
    liveState,
    liveNarrative,
    liveSteps,
    liveInferenceMeta,
    clientId,
  ]);

  // Effective view-model: if cached, render from cache; otherwise from
  // the live stream. The rest of the component reads only these values.
  const narrative = cached?.narrative ?? liveNarrative;
  const steps = cached ? cached.steps : liveSteps;
  // Per-iteration usage isn't persisted in the client-detail cache, so it's
  // only available on the live stream; cached re-opens render the trail flat.
  const iterationUsage = cached ? [] : liveIterationUsage;
  const state = cached ? ("done" as const) : liveState;
  const inferenceMeta = cached
    ? cached.inferenceMeta
    : liveInferenceMeta;

  useEffect(() => {
    dispatchHorizonFocusClient({
      name: clientName ?? "Client",
      clientId,
    });
  }, [clientId, clientName]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const detail = useMemo(
    () => tryParseJson<ClientDetail>(narrative),
    [narrative]
  );

  const sheetAccountId = detail?.client_id ?? clientId;

  const initials = useMemo(() => {
    const n = detail?.name ?? clientName ?? "";
    return n
      .split(/\s+/)
      .map((p) => p[0])
      .filter(Boolean)
      .slice(0, 2)
      .join("")
      .toUpperCase();
  }, [detail?.name, clientName]);

  return createPortal(
    <div
      data-horizon-overlay="client-detail" data-customer={sheetAccountId} data-name={plainText(detail?.name ?? clientName)}
      className="fixed inset-0 z-50 flex items-stretch justify-end bg-black/60 backdrop-blur-[4px] animate-fade-in"
      onClick={onClose}
    >
      <aside
        className="relative h-full w-full max-w-[600px] overflow-y-auto border-l border-border-soft bg-surface animate-fade-rise"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Ambient hero glow at the top of the sheet */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[220px] bg-hero-glow drift"
          aria-hidden
        />

        <div className="relative px-8 pb-16 pt-8">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 pr-4">
              {recordHref &&
              plainText(detail?.name ?? clientName).trim() ? (
                <a
                  href={recordHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block truncate text-[11px] font-medium uppercase tracking-[0.18em] text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
                >
                  {plainText(detail?.name ?? clientName).trim()}
                </a>
              ) : (
                <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-text-muted">
                  <TextWithSalesforceIds text={`client · ${clientId}`} />
                </div>
              )}
              <div className="mt-0.5 truncate font-mono text-[9px] uppercase tracking-[0.14em] text-text-muted/55">
                {clientId}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2">
              <InferenceModelBadge meta={inferenceMeta} />
              <button
                onClick={onClose}
                className="rounded-md p-1.5 text-text-muted transition hover:bg-surface2 hover:text-text"
                aria-label="Close"
              >
                <X size={24} />
              </button>
            </div>
          </div>

          <div className="mt-8 flex items-start gap-4">
            <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-accent-sheen font-display text-[18px] font-semibold text-bg shadow-glow">
              {initials || "—"}
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-display text-[30px] leading-tight tracking-tight text-text text-balance">
                {detail?.name ?? clientName ? (
                  recordHref ? (
                    <a
                      href={recordHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-inherit decoration-accent/40 underline-offset-4 hover:underline"
                    >
                      {plainText(detail?.name ?? clientName)}
                    </a>
                  ) : (
                    (detail?.name ?? clientName)
                  )
                ) : (
                  <span className="inline-block h-[1em] w-[60%] rounded shimmer" />
                )}
              </div>
              {detail?.summary ? (
                <p className="mt-2 max-w-prose text-[14px] leading-relaxed text-text-muted">
                  <BriefRichText
                    text={detail.summary}
                    clientId={sheetAccountId}
                    clientName={detail.name ?? clientName}
                    probeCoListedNames
                  />
                </p>
              ) : state === "streaming" && !detail ? (
                <div className="mt-3 space-y-2">
                  <div className="h-4 w-[80%] rounded shimmer" />
                  <div className="h-4 w-[65%] rounded shimmer" />
                </div>
              ) : null}
              {/* C-2 — Prep me / Why now? / Draft email entry points right
                  under the summary so the banker can pivot to action
                  without scrolling. Routes through the action registry. */}
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void dispatchAction({
                      kind: "prep",
                      label: "Prep me",
                      clientId,
                      clientName: detail?.name ?? clientName,
                    })
                  }
                  className="rounded-md border border-border-soft px-3 py-1.5 text-[12px] text-text-muted transition hover:border-accent/40 hover:text-text"
                >
                  Prep me
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void dispatchAction({
                      kind: "investigate",
                      label: "Why now?",
                      question: `Why is ${detail?.name ?? clientName ?? "this client"} worth attention right now? Look at data_360 for transactional/behavioral changes and salesforce_crm for recent activity.`,
                      context: `Client id: ${clientId}`,
                    })
                  }
                  className="rounded-md border border-border-soft px-3 py-1.5 text-[12px] text-text-muted transition hover:border-accent/40 hover:text-text"
                >
                  Why now?
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void dispatchAction({
                      kind: "draft_email",
                      label: "Draft email",
                      clientId,
                      clientName: detail?.name ?? clientName,
                      reason: "Warm check-in based on this week's signals.",
                    })
                  }
                  className="rounded-md border border-border-soft px-3 py-1.5 text-[12px] text-text-muted transition hover:border-accent/40 hover:text-text"
                >
                  Draft email
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div className="mt-5 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger/90">
              {error}
            </div>
          )}

          {detail?.profile && (
            <div className="mt-7 grid grid-cols-3 gap-3">
              <ProfileCell label="Segment" value={detail.profile.segment} />
              <ProfileCell label="Since" value={detail.profile.relationship_since} />
              <ProfileCell label="AUM" value={detail.profile.total_aum} />
            </div>
          )}

          {detail?.kpis && detail.kpis.length > 0 && (
            <Section title="Portfolio KPIs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {detail.kpis.map((k, i) => (
                  <div
                    key={i}
                    className="relative overflow-hidden rounded-xl border border-border-soft bg-surface p-4"
                  >
                    <div className="pointer-events-none absolute inset-0 bg-card-sheen opacity-50" aria-hidden />
                    <div className="relative flex items-center justify-between">
                      <div className="text-[10px] uppercase tracking-[0.14em] text-text-muted">
                        {k.label}
                      </div>
                      <DirectionBadge direction={k.direction} />
                    </div>
                    <div className="relative mt-2 font-display text-[22px] font-medium tracking-tight text-text">
                      {k.value}
                    </div>
                    <div
                      className={cn(
                        "relative mt-0.5 font-mono text-[11px]",
                        k.direction === "up"
                          ? "text-emerald-300"
                          : k.direction === "down"
                          ? "text-red-300"
                          : "text-text-muted"
                      )}
                    >
                      {k.delta}
                    </div>
                  </div>
                ))}
              </div>
            </Section>
          )}

          {detail?.opportunities && detail.opportunities.length > 0 && (
            <Section title="Open opportunities">
              <ul className="divide-y divide-border-soft">
                {detail.opportunities.map((o) => (
                  <li key={o.id} className="flex items-start justify-between gap-4 py-3">
                    <div>
                      <RecordNameLink
                        id={o.id}
                        label={o.name}
                        base={base}
                        className="text-[14px]"
                      />
                      <div className="mt-0.5 text-[12px] text-text-muted">
                        {o.stage}
                        {o.close_date ? ` · closes ${o.close_date}` : ""}
                      </div>
                    </div>
                    {o.amount && (
                      <div className="shrink-0 font-mono text-[12px] text-accent">
                        {o.amount}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {detail?.tasks && detail.tasks.length > 0 && (
            <Section title="Recent tasks">
              <ul className="space-y-2">
                {detail.tasks.map((t) => (
                  <li
                    key={t.id}
                    className="flex items-start justify-between gap-3 text-[13px]"
                  >
                    <RecordNameLink
                      id={t.id}
                      label={t.subject}
                      base={base}
                      className="text-[13px]"
                    />
                    <span className="shrink-0 font-mono text-[11px] text-text-muted">
                      {t.status}
                      {t.due_date ? ` · ${t.due_date}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {detail?.cases && detail.cases.length > 0 && (
            <Section title="Open cases">
              <ul className="space-y-2">
                {detail.cases.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-start justify-between gap-3 text-[13px]"
                  >
                    <RecordNameLink
                      id={c.id}
                      label={c.subject}
                      base={base}
                      className="text-[13px]"
                    />
                    <span className="shrink-0 font-mono text-[11px] text-text-muted">
                      {c.status}
                      {c.priority ? ` · ${c.priority}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {detail?.signals && detail.signals.length > 0 && (
            <Section title="Behavioral signals">
              <ul className="space-y-2">
                {detail.signals.map((s, i) => (
                  <li
                    key={i}
                    className="relative flex items-start gap-3 overflow-hidden rounded-lg border border-border-soft bg-surface px-3 py-2.5 text-[13px]"
                  >
                    <span
                      className={cn(
                        "absolute left-0 top-0 h-full w-[2px]",
                        s.severity === "high"
                          ? "bg-red-400"
                          : s.severity === "med"
                          ? "bg-amber-400"
                          : "bg-emerald-400"
                      )}
                      aria-hidden
                    />
                    <div className="flex-1">
                      <div className="text-text">
                        <BriefRichText
                          text={s.summary}
                          clientId={sheetAccountId}
                          clientName={detail.name ?? clientName}
                          probeCoListedNames
                        />
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-text-muted">
                        {s.kind} · {s.source}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {detail?.recommended_actions && detail.recommended_actions.length > 0 && (
            <Section title="Recommended actions">
              <p className="mb-4 max-w-prose text-[12px] leading-relaxed text-text-muted">
                Tap <span className="text-text/90">Approve &amp; run</span> to
                commit this draft to Salesforce under your session — same path
                as Pre-drafted actions.
              </p>
              <ul className="space-y-3">
                {detail.recommended_actions.map((a, i) => (
                  <SheetRecommendedActionRow
                    key={`recommended-${sheetAccountId}-${i}`}
                    action={a}
                    index={i}
                    clientId={clientId}
                    sheetAccountId={sheetAccountId}
                    clientName={detail.name ?? clientName}
                    base={base}
                  />
                ))}
              </ul>
            </Section>
          )}

          {steps.length > 0 && (
            <div className="mt-10">
              <ReasoningTrail inferenceMeta={inferenceMeta}
                steps={steps}
                iterationUsage={iterationUsage}
                defaultOpen={false}
              />
            </div>
          )}
        </div>
      </aside>
    </div>, document.body
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-10">
      <div className="mb-3 flex items-center gap-2 text-[11px] uppercase tracking-[0.22em] text-text-muted">
        <span className="inline-block h-[6px] w-[6px] rounded-full bg-accent/50" />
        {title}
      </div>
      {children}
    </div>
  );
}

function ProfileCell({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-border-soft bg-surface px-3 py-2.5">
      <div className="pointer-events-none absolute inset-0 bg-card-sheen opacity-60" aria-hidden />
      <div className="relative text-[10px] uppercase tracking-[0.14em] text-text-muted">
        {label}
      </div>
      <div className="relative mt-1 text-[13px] font-medium text-text">
        {value ?? "—"}
      </div>
    </div>
  );
}

function DirectionBadge({
  direction,
}: {
  direction: "up" | "down" | "flat";
}) {
  if (direction === "up") {
    return (
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300">
        <ArrowUpRight size={10} strokeWidth={2.6} />
      </span>
    );
  }
  if (direction === "down") {
    return (
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-red-400/15 text-red-300">
        <ArrowDownRight size={10} strokeWidth={2.6} />
      </span>
    );
  }
  return (
    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-surface2 text-text-muted">
      <Minus size={10} strokeWidth={2.6} />
    </span>
  );
}
