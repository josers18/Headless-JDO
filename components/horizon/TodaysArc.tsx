"use client";
import { dispatchAction } from "@/lib/client/actions/registry";
import type { Step } from "./ReasoningTrail";
import { bookCallStep, useBookLabels } from "@/lib/client/useBookLabels";
import { StudyGlyph } from "@/components/horizon/StudyGlyph";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAgentStream } from "@/lib/client/useAgentStream";
import { tryParseJson } from "@/lib/client/jsonStream";
import { InferenceModelBadge } from "./InferenceModelBadge";
import { ReasoningTrail } from "./ReasoningTrail";
import { ArcNode, ArcCluster } from "./ArcNode";
import { ArcTimeline, arcLeftPct } from "./ArcTimeline";
import { ClientDetailSheet } from "./ClientDetailSheet";
import { GhostPrompt } from "./GhostPrompt";
import { BriefRichText } from "./BriefRichText";
import { extractFirstSalesforceId } from "@/lib/salesforce/recordLink";
import { sanitizeProseLite } from "@/lib/safety/sanitize";
import { AGENT_STAGGER_MS } from "@/lib/client/agentStartStagger";
import type { ArcNodePayload,TodaysArcPayload } from "@/types/horizon";
import { dispatchHorizonFocusClient, HORIZON_REFRESH_ARC } from "@/lib/client/horizonEvents";
import { vibrateLight } from "@/lib/gestures";

function isArcNodePayload(o: unknown): o is ArcNodePayload {
  if (!o || typeof o !== "object") return false;
  const x = o as Record<string, unknown>;
  return (
    typeof x.id === "string" &&
    typeof x.type === "string" &&
    typeof x.start === "string" &&
    typeof x.duration_minutes === "number" &&
    typeof x.title === "string" &&
    typeof x.context === "string"
  );
}

function sortArcNodesByStart(nodes: ArcNodePayload[]): ArcNodePayload[] {
  return [...nodes].sort((a, b) => {
    const ta = Date.parse(a.start);
    const tb = Date.parse(b.start);
    if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
    if (Number.isNaN(ta)) return 1;
    if (Number.isNaN(tb)) return -1;
    return ta - tb;
  });
}

function isArcPayload(v: unknown): v is TodaysArcPayload {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  if (typeof o.now !== "string" || typeof o.end_of_day !== "string") {
    return false;
  }
  if (!Array.isArray(o.nodes) || !o.nodes.every(isArcNodePayload)) return false;
  if (o.lookahead_week != null && !Array.isArray(o.lookahead_week)) return false;
  if (o.lookahead_month != null && !Array.isArray(o.lookahead_month)) return false;
  return true;
}

function arcRowClientId(n: { client_id?: string; context: string; title: string }):
  | string
  | undefined {
  return (
    n.client_id ??
    extractFirstSalesforceId(n.context) ??
    extractFirstSalesforceId(n.title)
  );
}

function asPlain(x: unknown): string {
  if (x == null) return "";
  return typeof x === "string" ? x : String(x);
}

function titleShort(s: unknown): string {
  const str = asPlain(s);
  const w = str.trim().split(/\s+/).filter(Boolean).slice(0, 3);
  const all = str.trim().split(/\s+/).filter(Boolean);
  if (w.length === 0) return "";
  return all.length > 3 ? `${w.join(" ")}…` : w.join(" ");
}

export function TodaysArc() {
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
  const [awaitingKickoff, setAwaitingKickoff] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{
    clientId: string;
    name?: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const t = window.setTimeout(() => {
      if (cancelled) return;
      setAwaitingKickoff(false);
      void start("/api/arc", undefined, { method: "GET" });
    }, AGENT_STAGGER_MS.arc);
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
      void start("/api/arc?refresh=1", undefined, { method: "GET" });
    };
    window.addEventListener(HORIZON_REFRESH_ARC, fn);
    return () => window.removeEventListener(HORIZON_REFRESH_ARC, fn);
  }, [reset, start]);

  const onRescheduleIntent = useCallback((node: ArcNodePayload, deltaX: number) => {
    vibrateLight();
    void fetch("/api/arc-drag", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeId: node.id,
        title: node.title,
        deltaPx: deltaX,
        intent: "reschedule",
      }),
    }).catch(() => {});
  }, []);

  const arc = useMemo((): TodaysArcPayload | null => {
    const raw = tryParseJson<unknown>(narrative);
    if (!raw || !isArcPayload(raw)) return null;
    const week = Array.isArray(raw.lookahead_week)
      ? raw.lookahead_week.filter(isArcNodePayload)
      : [];
    const month = Array.isArray(raw.lookahead_month)
      ? raw.lookahead_month.filter(isArcNodePayload)
      : [];
    return {
      ...raw,
      lookahead_week: sortArcNodesByStart(week),
      lookahead_month: sortArcNodesByStart(month),
    };
  }, [narrative]);

  const isLoading =
    (state === "streaming" || (state === "idle" && awaitingKickoff)) && !arc;

  const { nowMs, endMs, tz } = useMemo(() => {
    if (!arc) return { nowMs: 0, endMs: 0, tz: undefined as string | undefined };
    const n = Date.parse(arc.now);
    const e = Date.parse(arc.end_of_day);
    return {
      nowMs: Number.isNaN(n) ? Date.now() : n,
      endMs: Number.isNaN(e) ? Date.now() + 36e5 * 4 : e,
      tz: undefined,
    };
  }, [arc]);

  const weekNodes = arc?.lookahead_week ?? [];
  const monthNodes = arc?.lookahead_month ?? [];

  const displayNodes = useMemo((): ArcNodePayload[] => {
    if (!arc) return [];
    const base = [...arc.nodes];
    const wins = arc.recommended_windows ?? [];
    for (let i = 0; i < wins.length; i++) {
      const w = wins[i];
      if (!w) continue;
      const startStr = typeof w.start === "string" ? w.start : String(w.start ?? "");
      const t = Date.parse(startStr);
      if (Number.isNaN(t)) continue;
      const dup = base.some(
        (n) => Math.abs(Date.parse(n.start) - t) < 120_000
      );
      if (dup) continue;
      const dmRaw = w.duration_minutes;
      const duration_minutes =
        typeof dmRaw === "number" && Number.isFinite(dmRaw)
          ? Math.max(5, Math.min(480, Math.round(dmRaw)))
          : 25;
      base.push({
        id: `rw-${i}-${startStr}`,
        type: "recommended",
        start: startStr,
        duration_minutes,
        title: titleShort(w.suggestion) || "Focus window",
        context: asPlain(w.suggestion),
      });
    }
    return sortArcNodesByStart(base).slice(0, 8);
  }, [arc]);

  const [followUps,setFollowUps]=useState<{tasks:{id:string;title:string;clientId?:string;name?:string;due:string}[];step?:Step;failed?:boolean}>();
  const needsFollowUps=!!arc && !displayNodes.length && state==="done";
  useEffect(()=>{
    setFollowUps(undefined);
    if (!needsFollowUps) return;
    const controller=new AbortController();
    fetch("/api/arc/follow-ups",{signal:controller.signal}).then(async response=>{
      if (!response.ok) throw Error("Task read failed");
      const data=await response.json();
      if (!controller.signal.aborted) setFollowUps({tasks:data.tasks,step:bookCallStep(data.call)});
    }).catch(()=>{if(!controller.signal.aborted)setFollowUps({tasks:[],failed:true});});
    return ()=>controller.abort();
  },[needsFollowUps]);
  const {labels,steps:labelSteps}=useBookLabels(displayNodes.map(arcRowClientId));
  const selected = useMemo(
    () => displayNodes.find((x) => x.id === selectedId) ?? null,
    [displayNodes, selectedId]
  );

  const activateNode = useCallback(
    (node: ArcNodePayload) => {
      const scid = arcRowClientId(node);
      if (scid) {
        const name = titleShort(node.title) || "Client";
        dispatchHorizonFocusClient({ name, clientId: scid });
        setSheet({ clientId: scid, name });
        setSelectedId(null);
      } else {
        setSheet(null);
        setSelectedId((id) => (id === node.id ? null : node.id));
      }
    },
    []
  );

  const nowRailPct = useMemo(() => {
    const span = endMs - nowMs;
    if (span <= 0) return 0;
    const t = Date.now();
    const u = Math.min(endMs, Math.max(nowMs, t));
    return ((u - nowMs) / span) * 100;
  }, [nowMs, endMs]);

  // ISSUE 2 (C) — Collision clustering. Any two nodes whose leftPct
  // differ by less than this threshold get folded into an ArcCluster
  // so their labels stop overlapping. 4% of a 520px-wide track is
  // ~21px, roughly a dot diameter + a hair of breathing room.
  const CLUSTER_PCT_THRESHOLD = 4;

  const renderGroups = useMemo(() => {
    if (!arc || !nowMs || !endMs) return [];
    type Group = { leftPct: number; nodes: ArcNodePayload[] };
    const withPct = displayNodes
      .map((n) => {
        const ev = Date.parse(n.start);
        if (Number.isNaN(ev)) return null;
        return { node: n, leftPct: arcLeftPct(nowMs, endMs, ev) };
      })
      .filter((x): x is { node: ArcNodePayload; leftPct: number } => x !== null)
      .sort((a, b) => a.leftPct - b.leftPct);

    const groups: Group[] = [];
    for (const { node, leftPct } of withPct) {
      const last = groups[groups.length - 1];
      if (last && Math.abs(last.leftPct - leftPct) < CLUSTER_PCT_THRESHOLD) {
        last.nodes.push(node);
        // Re-center the group so subsequent nodes compare against the
        // running mean, not the first bucket's anchor.
        last.leftPct =
          (last.leftPct * (last.nodes.length - 1) + leftPct) /
          last.nodes.length;
      } else {
        groups.push({ leftPct, nodes: [node] });
      }
    }
    return groups;
  }, [displayNodes, nowMs, endMs, arc]);

  const [full,setFull]=useState(false);
  return (
    <div data-horizon-section="arc">
      <div className="head">
        <h2><StudyGlyph kind="calendar"/>
          Today&apos;s arc
          <InferenceModelBadge meta={inferenceMeta} />
        </h2>
        {arc && <button aria-controls="arc-schedule" aria-expanded={full} onClick={()=>setFull(!full)}>{full?"Close schedule":"Full schedule"}</button>}
        {isLoading && (steps.length > 0 || iterationUsage.length > 0 || !!usage) && (
          <span className="font-mono text-[10px] text-text-muted/70">
            {steps.length} MCP call{steps.length === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {error && (
        <div className="mt-4 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger/90">
          {error}
        </div>
      )}

      {isLoading && !error && (
        <div className="mt-6 space-y-3">
          <div className="h-4 w-full max-w-md rounded shimmer" />
          <div className="h-[100px] w-full rounded-xl shimmer" />
        </div>
      )}

      {arc && displayNodes.slice(0,full?undefined:3).map(n=>{
        const clientId=arcRowClientId(n);
        const event={event:["calendar","Meeting"],deadline:["alert","Deadline"],recommended:["clock","Focus"],blocked:["task","Reserved"]} as const;
        const [glyph,label]=event[n.type] ?? ["calendar","Scheduled"];
        return <div key={n.id} className="row arc-entry"><StudyGlyph kind={glyph}/><div><strong>{new Date(n.start).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:tz})} · {n.title}</strong><p>{clientId ? <button className="profile-link" onClick={()=>activateNode(n)}>{labels[clientId] || "View relationship"}</button> : label+" · "+n.duration_minutes+" minutes"}</p>{selectedId===n.id && <p>{n.context}</p>}</div><div className="arc-actions"><button onClick={()=>clientId?void dispatchAction({kind:"prep",label:"Prep",clientId,meetingHint:n.title}):activateNode(n)}>{clientId?"Prep":"Open"}</button></div></div>;
      })}
      {arc && nowMs && endMs && (
        <div>
          <details id="arc-schedule" open={full}><summary>Full schedule and timeline</summary>
        <div className="mt-6 animate-fade-rise rounded-xl border border-border-soft bg-surface px-5 py-5">
          <div className="overflow-x-auto overscroll-x-contain pb-2 [-webkit-overflow-scrolling:touch] snap-x snap-mandatory md:snap-none md:overflow-visible">
            <div className="relative min-w-[min(100%,520px)] snap-center md:min-w-0">
              <ArcTimeline
                nowMs={nowMs}
                endMs={endMs}
                nowRailPct={nowRailPct}
                tz={tz}
              >
                {renderGroups.map((group) => {
                  if (group.nodes.length === 1) {
                    const node = group.nodes[0]!;
                    return (
                      <ArcNode
                        key={node.id}
                        node={node}
                        leftPct={group.leftPct}
                        selected={selectedId === node.id}
                        onActivate={() => activateNode(node)}
                        onRescheduleIntent={onRescheduleIntent}
                      />
                    );
                  }
                  // Cluster — uses a synthetic id derived from its
                  // members so selection survives a re-render as long
                  // as the bucket composition is stable.
                  const clusterId = `cluster:${group.nodes
                    .map((n) => n.id)
                    .join("|")}`;
                  return (
                    <ArcCluster
                      key={clusterId}
                      nodes={group.nodes}
                      leftPct={group.leftPct}
                      selected={selectedId === clusterId}
                      onActivate={() =>
                        setSelectedId((id) =>
                          id === clusterId ? null : clusterId
                        )
                      }
                      onSelectChild={(n) => {
                        setSelectedId(null);
                        activateNode(n);
                      }}
                    />
                  );
                })}
              </ArcTimeline>

              {displayNodes.length === 0 && (
                <p className="mt-2 text-center text-[11px] text-text-muted/80">
                  No timed items on the arc yet — suggested focus below.
                </p>
              )}

              {selected &&
                (() => {
                  const scid = arcRowClientId(selected);
                  return (
                    <div className="mt-4 rounded-lg border border-border-soft bg-surface2 px-4 py-3 text-[13px] leading-relaxed animate-fade-in">
                      <div className="font-medium text-text">
                        <BriefRichText
                          text={selected.title}
                          clientId={scid}
                          probeCoListedNames
                        />
                      </div>
                      <p className="mt-1.5 text-text-muted">
                        <BriefRichText
                          text={selected.context}
                          clientId={scid}
                          probeCoListedNames
                        />
                      </p>
                      {scid && (
                        <p className="mt-2 font-mono text-[10px] text-text-muted/70">
                          <BriefRichText
                            text={`Client: ${scid}`}
                            clientId={scid}
                            probeCoListedNames
                          />
                        </p>
                      )}
                    </div>
                  );
                })()}

              {arc.recommended_windows && arc.recommended_windows.length > 0 && (
                <ul className="mt-4 space-y-2">
                  {arc.recommended_windows.map((w, i) => (
                    <li
                      key={`${w.start}-${i}`}
                      className="rounded-md border border-border-soft bg-surface2 px-3 py-2 text-[12px] text-text-muted"
                    >
                      <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-accent/90">
                        Suggested focus
                      </span>
                      <p className="mt-1 text-text/90">
                        <BriefRichText
                          text={sanitizeProseLite(w.suggestion)}
                          clientId={extractFirstSalesforceId(w.suggestion)}
                          probeCoListedNames
                        />
                      </p>
                    </li>
                  ))}
                </ul>
              )}

              {/* B-2 — "This week" and "This month" lookaheads moved into
                  the Priority Queue's tiered groups below (Today /
                  This week / Watch). Keeping them here duplicated the
                  data and added scroll noise. The Arc stays about *today's*
                  shape only. */}
            </div>
          </div>
        </div>
        </details></div>
      )}

      {needsFollowUps && <div className="arc-followups">
        <p>No calendar items scheduled for today.</p>
        {[...weekNodes,...monthNodes].filter(isArcNodePayload).slice(0,full?undefined:2).map(node=><div className="row arc-entry" key={node.id}><StudyGlyph kind="calendar"/><div><small>Upcoming · {new Date(node.start).toLocaleDateString()}</small><strong>{node.title}</strong></div></div>)}
        {followUps?.tasks.length ? <h3>Follow-ups due</h3> : null}
        {followUps?.tasks.map(task=><div className="row arc-entry" key={task.id}><StudyGlyph kind="task"/><div><small>Due {task.due}</small><strong>{task.title}</strong>{task.clientId && <button className="profile-link" onClick={()=>setSheet({clientId:task.clientId!,name:task.name})}>{task.name || "View relationship"}</button>}</div>{task.clientId && <div className="arc-actions"><button onClick={()=>void dispatchAction({kind:"prep",label:"Prep",clientId:task.clientId!,clientName:task.name,meetingHint:task.title})}>Prep</button></div>}</div>)}
        {!followUps ? <p role="status">Checking Salesforce follow-ups…</p> : followUps.failed ? <p>Salesforce follow-ups are unavailable.</p> : !followUps.tasks.length && <p>No outstanding tasks due through today.</p>}
      </div>}

      {(steps.length > 0 || labelSteps.length > 0 || iterationUsage.length > 0 || !!usage) && (
        <div className="mt-6">
          <ReasoningTrail component="Today’s arc" inferenceMeta={inferenceMeta}
            steps={[...steps,...labelSteps,...(followUps?.step?[followUps.step]:[])]}
            usage={usage} iterationUsage={iterationUsage}
            defaultOpen={false}
          />
        </div>
      )}

      {sheet && (
        <ClientDetailSheet
          clientId={sheet.clientId}
          clientName={sheet.name}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}
