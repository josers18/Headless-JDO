"use client";
import { ProfileRecordSections } from "./ProfileRecordSections";
import { StudyGlyph } from "./StudyGlyph";
import { createPortal } from "react-dom";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { dispatchHorizonFocusClient } from "@/lib/client/horizonEvents";
import { dispatchAction } from "@/lib/client/actions/registry";
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ExternalLink,
  Mail,
  Phone,
  ScanSearch,
  Loader2,
  Minus,
  X,
} from "lucide-react";
import { useAgentStream } from "@/lib/client/useAgentStream";
import { tryParseJson } from "@/lib/client/jsonStream";
import { readCachedClientDetail, writeCachedClientDetail } from "@/lib/client/clientDetailCache";
import { cn, plainText } from "@/lib/utils";
import { ReasoningTrail } from "./ReasoningTrail";
import { MarkdownView } from "./MarkdownView";
import { BriefRichText } from "./BriefRichText";
import { useSfInstanceUrl } from "./SfInstanceProvider";
import { inferSalesforceObjectFromId, lightningRecordViewUrl } from "@/lib/salesforce/recordLink";
import type { DraftAction,McpServerName } from "@/types/horizon";
import { extractRecordIdFromActionResult, type DraftCardStatus } from "@/components/horizon/DraftActionCard";

function RecordNameLink({
  id,
  label,
  base,
  className,
  fields,
}: {
  id: string;
  label: string;
  base: string | null;
  className?: string;
  fields: Record<string,string | number | null | undefined>;
}) {
  const drawer=useRef<HTMLDialogElement>(null);
  const type=inferSalesforceObjectFromId(id);
  const href=base && type ? lightningRecordViewUrl(base,id) : null;
  return <>
    <button type="button" className={cn("profile-link",className)} onClick={()=>drawer.current?.showModal()}>{label}</button>
    <dialog aria-label={(type ?? "Record")+" details"} ref={drawer} onKeyDown={e=>{if(e.key==="Escape")e.stopPropagation()}}>
      <div className="drawerhead"><button onClick={()=>drawer.current?.close()}>‹ Back to profile</button><button aria-label="Close record" className="drawer-x" onClick={()=>drawer.current?.close()}>×</button></div>
      <small>{type} details</small><h2>{label}</h2>
      <dl className="facts">{Object.entries(fields).filter(([,v])=>v!=null && v!=="").map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
      <div className="actions">{href && <a href={href} target="_blank" rel="noopener noreferrer">Open in Salesforce</a>}</div>
    </dialog>
  </>;
}

// ClientDetailSheet opens from the Priority Queue. It streams /api/client/[id]
// live so the banker sees MCP activity immediately; when the JSON object
// closes mid-stream we render the 360° view. Escape closes it.
interface ClientDetail {
  crmOverview?: boolean;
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
    progress, partial, narrative: liveNarrative,
    steps: liveSteps,
    usage: liveUsage,
    iterationUsage: liveIterationUsage,
    state: liveState,
    error,
    inferenceMeta: liveInferenceMeta,
    start, cancel,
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

  const [preview,setPreview] = useState<ClientDetail | null>(null);
  const [full,setFull] = useState(false);
  const [attempt,setAttempt] = useState(0);
  useEffect(() => {
    if (cached) return;
    const params = new URLSearchParams();
    if (clientName) params.set("name",clientName);
    if (full) params.set("full","1");
    const url = "/api/client/"+encodeURIComponent(clientId)+"?"+params;
    void start(url, undefined, {
      method:"GET", description:clientName ? "Review relationship details for "+plainText(clientName) : undefined,
      onProfileSnapshot: text => setPreview(tryParseJson<ClientDetail>(text)),
    });
    return cancel;
  }, [clientId, clientName, start, cancel, cached, attempt, full]);

  // Snapshot to cache when the live stream completes successfully and we
  // have parseable JSON. We require successful parse because a half-baked
  // narrative would render broken on the next open. Also persist the
  // reasoning trail steps so the demo's trust-layer beat still works on
  // cache hits.
  useEffect(() => {
    if (cached) return;
    if (liveState !== "done") return;
    const parsed = tryParseJson<ClientDetail>(liveNarrative);
    if (!parsed?.summary || !parsed.name) return;
    writeCachedClientDetail({
      clientId,
      narrative: liveNarrative,
      steps: liveSteps,
      iterationUsage: liveIterationUsage,
      usage: liveUsage,
      inferenceMeta: liveInferenceMeta,
      cachedAt: new Date().toISOString(),
    });
    // Update local state so subsequent renders read from the cache path
    // — keeps the source of truth single after completion.
    setCached({
      clientId,
      narrative: liveNarrative,
      steps: liveSteps,
      iterationUsage: liveIterationUsage,
      usage: liveUsage,
      inferenceMeta: liveInferenceMeta,
      cachedAt: new Date().toISOString(),
    });
  }, [
    cached,
    liveState,
    liveNarrative,
    liveSteps,
    liveUsage,
    liveIterationUsage,
    liveInferenceMeta,
    clientId,
  ]);

  // Effective view-model: if cached, render from cache; otherwise from
  // the live stream. The rest of the component reads only these values.
  const narrative = cached?.narrative ?? liveNarrative;
  const steps = cached ? cached.steps : liveSteps;
  const iterationUsage = cached ? cached.iterationUsage ?? [] : liveIterationUsage;
  const usage = cached ? cached.usage : liveUsage;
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

  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = modal.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const enriched = useMemo(
    () => tryParseJson<ClientDetail>(narrative),
    [narrative]
  );

  const detail = enriched?.summary && enriched.name ? enriched : preview?.client_id.slice(0,15) === clientId.slice(0,15) ? preview : null;
  const retry = () => setAttempt(value => value + 1);
  const unavailable = state === "error" || (state === "done" && !enriched?.summary);
  const sheetAccountId = detail?.client_id ?? clientId;

  const initials = useMemo(() => {
    const n = detail?.name ?? clientName ?? "";
    const parts = n.trim().split(/\s+/);
    return [parts[0], ...(parts.length > 1 ? [parts[parts.length - 1]] : [])]
      .map(part => part?.charAt(0)).join("").toUpperCase();
  }, [detail?.name, clientName]);

  return createPortal(
    <dialog ref={modal} aria-label="Customer profile" onCancel={onClose}
      data-horizon-overlay="client-detail" data-customer={sheetAccountId} data-name={plainText(detail?.name ?? clientName)}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <aside
        className="relative h-full w-full max-w-[600px] overflow-y-auto border-l border-border-soft bg-surface animate-fade-rise"
        onClick={(e) => e.stopPropagation()}
      >
        <article className="client-profile">
          <header className="profile-identity">
            <div className="profile-bar">
              <span>Customer profile</span>
              <button type="button" aria-label="Close" onClick={onClose}><X size={20}/></button>
            </div>
            <div className="profile-nameplate">
              <span className="profile-seal" aria-hidden="true">{initials || "—"}</span>
              <div className="client-heading">
                <h2>{plainText(detail?.name ?? clientName) || "Customer"}</h2>
                <div className="profile-identifiers">
                  <span>Account ID <code>{sheetAccountId}</code></span>
                  {recordHref && <a href={recordHref} target="_blank" rel="noopener noreferrer">Open in Salesforce <ExternalLink size={13}/></a>}
                </div>
              </div>
            </div>
            <div className="profile-actions">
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
                >
                  <Phone size={15}/> Prepare a call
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
                >
                  <ScanSearch size={15}/> Why now?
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
                >
                  <Mail size={15}/> Draft email
                </button>
            </div>
          </header>
          <div className="profile-body">
            <section className="relationship-summary">
              <h3>Relationship overview</h3>
              {detail?.summary && /\*\*|\]\(|^#{1,6} /m.test(detail.summary) ? <MarkdownView source={detail.summary} className="mt-2"/> : detail?.summary ? (
                <p className="mt-2 max-w-prose text-[14px] leading-relaxed text-text-muted">
                  <BriefRichText
                    text={detail.summary}
                    clientId={sheetAccountId}
                    clientName={detail.name ?? clientName}
                    probeCoListedNames
                  />
                </p>
              ) : null}
              {(state === "idle" || state === "streaming") && <div className="generation-progress" role="status">
                <p><Loader2 size={16} className="animate-spin"/>{progress || "Loading the Salesforce relationship…"}</p>
                {steps.at(-1) && <small>{steps.at(-1)?.tool} · {steps.at(-1)?.status}</small>}
                {partial && !detail && <MarkdownView source={partial}/>}
              </div>}
              {detail?.crmOverview && !full && state === "done" && <button type="button" onClick={() => {
                setPreview(detail); setCached(null); setFull(true);
              }}>Explore additional sources</button>}
              {unavailable && <div role="status"><p>{detail ? "Salesforce records are available. Additional insights could not be loaded." : error || "The profile could not be loaded."}</p>
                <button type="button" onClick={retry}>Try again</button></div>}
            </section>


          {/^001[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(clientId) && <ProfileRecordSections key={clientId} id={clientId}/>}

          {detail?.profile && Object.values(detail.profile).some(Boolean) && (
            <div className="facts">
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
                    className="client-balance"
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
                  <li key={o.id} className="client-record"><StudyGlyph kind="pipeline"/>
                    <div>
                      <RecordNameLink
                        id={o.id} fields={{Stage:o.stage,Amount:profileAmount(o.amount),"Close date":profileDate(o.close_date)}}
                        label={o.name}
                        base={base}
                        className="text-[14px]"
                      />
                      <div className="mt-0.5 text-[12px] text-text-muted">
                        {o.stage}
                        {o.close_date ? ` · Target close ${profileDate(o.close_date)}` : ""}
                      </div>
                    </div>
                    {o.amount != null && o.amount !== "" && (
                      <div className="shrink-0 font-mono text-[12px] text-accent">
                        {profileAmount(o.amount)}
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
                    className="client-record"
                  ><StudyGlyph kind="task"/>
                    <RecordNameLink
                      id={t.id} fields={{Status:t.status,"Due date":t.due_date}}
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
                    className="client-record"
                  ><StudyGlyph kind="case"/>
                    <RecordNameLink
                      id={c.id} fields={{Status:c.status,Priority:c.priority}}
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

          {(steps.length > 0 || iterationUsage.length > 0 || !!usage) && (
            <div className="mt-10">
              <ReasoningTrail component="Customer profile" inferenceMeta={inferenceMeta}
                steps={steps}
                usage={usage} iterationUsage={iterationUsage}
                defaultOpen={false}
              />
            </div>
          )}
          </div>
        </article>
      </aside>
    </dialog>, document.body
  );
}

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const recordDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

function profileAmount(value?: string) {
  const raw = String(value ?? "").trim().replace(/^\$/, "").replace(/,/g, "");
  return /^-?\d+(?:\.\d+)?$/.test(raw) ? dollars.format(Number(raw)) : value;
}

function profileDate(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) ? recordDate.format(date) : value;
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="profile-section"><h3>{title}</h3>{children}</section>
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
    value ? <dl><dt>{label}</dt><dd>{plainText(value)}</dd></dl> : null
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
