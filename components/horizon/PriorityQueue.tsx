"use client";
import { StudyGlyph } from "@/components/horizon/StudyGlyph";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { PriorityClient } from "@/types/horizon";
import { useAgentStream } from "@/lib/client/useAgentStream";
import { tryParseJson } from "@/lib/client/jsonStream";
import { cn } from "@/lib/utils";
import { InferenceModelBadge } from "./InferenceModelBadge";
import { ReasoningTrail } from "./ReasoningTrail";
import { ClientDetailSheet } from "./ClientDetailSheet";
import { GhostPrompt } from "./GhostPrompt";
import { BriefRichText } from "./BriefRichText";
import { inferSalesforceObjectFromId, lightningRecordViewUrl } from "@/lib/salesforce/recordLink";
import { useSfInstanceUrl } from "./SfInstanceProvider";
import { DraftActionCard, type DraftCardStatus, type StreamedDraft } from "./DraftActionCard";
import { useDrafts } from "./DraftsContext";
import { dispatchHorizonFocusClient, HORIZON_REFRESH_PRIORITY } from "@/lib/client/horizonEvents";
import { type ActionSpec } from "./ActionRow";
import { dispatchAction, isSnoozed } from "@/lib/client/actions/registry";
import { AGENT_STAGGER_MS } from "@/lib/client/agentStartStagger";
import { useSectionContentReporter } from "./SectionContentPresence";

type Tier = "critical" | "important" | "watch";

function tierForScore(score: number): Tier {
  if (score >= 90) return "critical";
  if (score >= 70) return "important";
  return "watch";
}

export function PriorityQueue() {
  const {
    narrative,
    steps,
    iterationUsage,
    usage,
    state,
    error,
    inferenceMeta,
    start,
    reset,
    cancel,
  } = useAgentStream();
  /** True until the staggered first fetch is handed to `start` (skeleton vs idle). */
  const [awaitingKickoff, setAwaitingKickoff] = useState(true);
  const [filter,setFilter] = useState("all");
  const [selectedClient, setSelectedClient] = useState<PriorityClient | null>(
    null
  );
  const [allRows,setAllRows]=useState(false);
  const {
    drafts,
    statuses,
    approve,
    dismiss,
    setPriorityClientIds,
  } = useDrafts();

  useEffect(() => {
    let cancelled = false;
    const t = window.setTimeout(() => {
      if (cancelled) return;
      setAwaitingKickoff(false);
      void start("/api/priority", undefined, { method: "GET" }).catch(() => {});
    }, AGENT_STAGGER_MS.priority);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
      cancel();
    };
  }, [cancel, start]);

  useEffect(() => {
    const fn = () => {
      reset();
      // ?refresh=1 bypasses the daily section cache.
      void start("/api/priority?refresh=1", undefined, { method: "GET" }).catch(
        () => {}
      );
    };
    window.addEventListener(HORIZON_REFRESH_PRIORITY, fn);
    return () => window.removeEventListener(HORIZON_REFRESH_PRIORITY, fn);
  }, [reset, start]);

  const { clients, note } = useMemo(() => parsePriorityPayload(narrative), [
    narrative,
  ]);

  useEffect(() => {
    setPriorityClientIds(clients.map((c) => c.client_id));
  }, [clients, setPriorityClientIds]);

  const reportPresence = useSectionContentReporter("priority");
  useEffect(() => {
    reportPresence(clients.length > 0);
  }, [clients.length, reportPresence]);

  const available=clients.filter(c=>!isSnoozed("priority:"+c.client_id));
  const overdue=(c:PriorityClient)=>/\boverdue\b|past due/i.test(c.reason);
  const filtered=available.filter(c=>filter==="all" || (filter==="overdue"?overdue(c):tierForScore(c.score)==="critical"));
  const isLoading =
    state === "streaming" || (state === "idle" && awaitingKickoff);
  const emptyMessage =
    state === "error"
      ? error ?? "Priority queue unavailable."
      : note ?? null;

  return (
    <div data-horizon-section="priority">
      <div className="head">
        <h2><StudyGlyph kind="queue"/>
          Priority queue
          <InferenceModelBadge meta={inferenceMeta} />
        </h2>
        {available.length>0 && <button onClick={()=>void dispatchAction({kind:"investigate",label:"Prep all",question:"Prepare a short briefing for each relationship in this queue: "+available.map(c=>c.name).join(", ")})}>Prep all</button>}
        {isLoading && (
          <span className="font-mono text-[10px] text-text-muted/70">
            {steps.length > 0
              ? `${steps.length} MCP call${steps.length === 1 ? "" : "s"}`
              : "reasoning…"}
          </span>
        )}
      </div>

      <div>
        {isLoading && clients.length === 0 && (
          <ul className="space-y-1">
            <li className="h-[72px] rounded-lg shimmer" aria-hidden />
            <li className="h-[72px] rounded-lg shimmer" aria-hidden />
            <li className="h-[72px] rounded-lg shimmer" aria-hidden />
          </ul>
        )}
        {!isLoading && clients.length === 0 && (
          <p className="py-4 text-sm text-text-muted">
            {emptyMessage ?? "No priorities available yet."}
          </p>
        )}

        {!isLoading && clients.length > 0 && (
          <>
            <div className="queue-filters" aria-label="Priority filters">{[["all","All",available.length],["overdue","Overdue",available.filter(overdue).length],["today","Today",available.filter(c=>tierForScore(c.score)==="critical").length]].map(([id,label,count])=><button key={id} aria-pressed={filter===id} onClick={()=>{setFilter(String(id));setAllRows(false)}}>{label} <b>{count}</b></button>)}</div>
            <PriorityGroup clients={allRows?filtered:filtered.slice(0,3)} drafts={drafts} statuses={statuses} onApprove={approve} onDismiss={dismiss} onOpenClient={c=>{dispatchHorizonFocusClient({name:c.name,clientId:c.client_id});setSelectedClient(c)}}/>
            {!filtered.length && <p>No priorities in this view.</p>}
            {filtered.length>3 && <button onClick={()=>setAllRows(!allRows)}>{allRows?"Show fewer":"View all "+filtered.length+" priorities"}</button>}
          </>
        )}
      </div>

      {(steps.length > 0 || iterationUsage.length > 0 || !!usage) && (
        <div className="mt-6">
          <ReasoningTrail component="Priority queue" inferenceMeta={inferenceMeta}
            steps={steps}
            usage={usage} iterationUsage={iterationUsage}
            defaultOpen={false}
          />
        </div>
      )}

      {selectedClient && (
        <ClientDetailSheet
          clientId={selectedClient.client_id}
          clientName={selectedClient.name}
          onClose={() => setSelectedClient(null)}
        />
      )}
    </div>
  );
}

function PriorityGroup({
  clients,
  drafts,
  statuses,
  onApprove,
  onDismiss,
  onOpenClient,
}: {
  clients: PriorityClient[];
  drafts: StreamedDraft[];
  statuses: Record<string, DraftCardStatus>;
  onApprove: (d: StreamedDraft) => void | Promise<void>;
  onDismiss: (d: StreamedDraft) => void;
  onOpenClient: (c: PriorityClient) => void;
}) {
  if (clients.length === 0) return null;
  return (
        <ul className="priority-list">
          {clients.map((c, idx) => {
              const overdue=c.reason.match(/(?:\d+ days? )?overdue|past due/i)?.[0];
              const label=overdue || ({critical:"Today",important:"This week",watch:"Watch"})[tierForScore(c.score)];
              const primary: ActionSpec = {
                label: "Prep me",
                action: {
                  kind: "prep",
                  label: "Prep me",
                  clientId: c.client_id,
                  clientName: c.name,
                },
              };
              const secondary: ActionSpec = {
                label: "Why?",
                action: {
                  kind: "investigate",
                  label: "Why?",
                  question: `Why is ${c.name} ranked here in my priority queue today? Quote the specific signals.`,
                  context: `Client id: ${c.client_id}. Score: ${c.score}.`,
                },
              };
              const overflow: ActionSpec[] = [
                {
                  label: "Draft email",
                  action: {
                    kind: "draft_email",
                    label: "Draft email",
                    clientId: c.client_id,
                    clientName: c.name,
                    reason: c.reason,
                  },
                },
                {
                  label: "Draft call script",
                  action: {
                    kind: "draft_call",
                    label: "Draft call script",
                    clientId: c.client_id,
                    clientName: c.name,
                    reason: c.reason,
                  },
                },
                {
                  label: "Create task",
                  action: {
                    kind: "create_task",
                    label: "Create task",
                    clientId: c.client_id,
                    clientName: c.name,
                    subject: `Follow up with ${c.name}`,
                    dueHint: "this week",
                  },
                },
                {
                  label: "Snooze 1 hour",
                  action: {
                    kind: "snooze",
                    label: "Snooze 1 hour",
                    itemKey: `priority:${c.client_id}`,
                    minutes: 60,
                  },
                },
                {
                  label: "Dismiss",
                  action: {
                    kind: "dismiss",
                    label: "Dismiss",
                    itemKey: `priority:${c.client_id}`,
                  },
                },
              ];

              return (
                <li key={c.client_id} className="animate-fade-rise">
                  <article className="priority">
                    <span className="rank">{idx + 1}</span>
                    <div>
                      <small><StudyGlyph kind={overdue?"alert":"calendar"}/>{label}</small>
                      <h3><PriorityClientNameLink name={c.name} clientId={c.client_id} onOpen={()=>onOpenClient(c)}/></h3>
                      <p><BriefRichText text={c.reason} clientId={c.client_id} clientName={c.name}/></p>
                      <small>{c.sources?.map(source=>({salesforce_crm:"CRM",data_360:"Data 360",tableau_next:"Tableau Next"}[source as string] ?? source)).join(" · ")}</small>
                    </div>
                    <button onClick={()=>void dispatchAction(primary.action)}>Prep</button>
                  </article>
                  <details className="priority-options"><summary>More actions</summary>
                    <small>Priority score {c.score}</small>
                    <div className="actions">{[secondary,...overflow].map(spec=><button key={spec.label} onClick={()=>void dispatchAction(spec.action)}>{spec.label}</button>)}</div>
                  {drafts
                    .filter((d) => d.target_id === c.client_id)
                    .map((d, j) => {
                      const st = statuses[d.id] ?? { kind: "idle" as const };
                      if (st.kind === "dismissed") return null;
                      return (
                        <DraftActionCard
                          key={d.id}
                          draft={d}
                          index={j}
                          status={st}
                          compact
                          onApprove={onApprove}
                          onDismiss={() => onDismiss(d)}
                        />
                      );
                    })}
                  </details>
                </li>
              );
            })}
        </ul>
  );
}

interface PriorityPayload {
  clients: PriorityClient[];
  note: string | null;
}

function PriorityClientNameLink({
  name,
  clientId,
  onOpen,
}: {
  onOpen: () => void;
  name: string;
  clientId: string;
}) {
  const base = useSfInstanceUrl();
  const href =
    base && inferSalesforceObjectFromId(clientId)
      ? lightningRecordViewUrl(base, clientId)
      : null;
  if (!href) {
    return <button className="profile-link" onClick={onOpen}>{name}</button>;
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="profile-link"
      onClick={e=>{if(!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey){e.preventDefault();onOpen()}}}
    >
      {name}
    </a>
  );
}

function parsePriorityPayload(text: string): PriorityPayload {
  if (!text || !text.trim()) return { clients: [], note: null };
  const parsed = tryParseJson<{
    clients?: PriorityClient[];
    error?: string;
  }>(text);
  if (!parsed) return { clients: [], note: null };
  if (Array.isArray(parsed.clients) && parsed.clients.length > 0) {
    return { clients: parsed.clients, note: null };
  }
  if (typeof parsed.error === "string") {
    return { clients: [], note: parsed.error };
  }
  return { clients: [], note: null };
}
