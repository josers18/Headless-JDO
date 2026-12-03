"use client";

import { StudyGlyph } from "@/components/horizon/StudyGlyph";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useState } from "react";
import { HORIZON_REFRESH_BRIEF } from "@/lib/client/horizonEvents";
import { dispatchHorizonFocusClient } from "@/lib/client/horizonEvents";
import { ChevronDown } from "lucide-react";
import { ReasoningTrail } from "./ReasoningTrail";
import { BriefRichText } from "./BriefRichText";
import { ClientDetailSheet } from "./ClientDetailSheet";
import { GhostPrompt } from "./GhostPrompt";
import { formatBriefDates, lifeEventItem } from "@/lib/briefPresentation";
import { mcpServerName } from "@/lib/mcp/displayNames";
import { useAgentStream } from "@/lib/client/useAgentStream";
import { useSpokenNarration } from "@/lib/client/useSpokenNarration";
import { tryParseJson } from "@/lib/client/jsonStream";
import { briefItemKey, readRightNowSnooze, writeRightNowSnooze } from "@/lib/client/rightNowSnooze";
import { dispatchAction } from "@/lib/client/actions/registry";
import { BriefContacts } from "./BriefContacts";
import { rightNowGhostAskContext } from "@/lib/prompts/right-now-ghost";
import type {
BriefItem,
BriefLifeEventRow,
MorningBrief as Brief,
} from "@/types/horizon";
import { cn, plainText } from "@/lib/utils";
import { AGENT_STAGGER_MS } from "@/lib/client/agentStartStagger";
import { sanitizeProseLite } from "@/lib/safety/sanitize";

// HOTFIX 2026-04-21: When the agent returns a malformed greeting
// (bare name, empty string, just ", Jose.") the hero area was
// rendering "Jose," with no time-of-day phrase. Client-side fallback
// reconstructs the greeting from the browser's wall clock so the
// page header is never broken even if the prompt regresses again.
function timeOfDayPhrase(): string {
  const h = new Date().getHours();
  if (h >= 6 && h < 11) return "Good morning";
  if (h >= 11 && h < 19) return "Good afternoon";
  return "Good evening";
}

function repairGreeting(raw: string | undefined): string {
  const g = (raw ?? "").trim();
  const hasPrefix = /^(good\s+(morning|afternoon|evening|day))\b/i.test(g);
  if (hasPrefix) return g;
  // Strip a leading bare-name + comma ("Jose," / "Jose.") and prepend a
  // band-appropriate time-of-day phrase. If the raw greeting is empty
  // or just punctuation, fall through to a name-less hello.
  const stripped = g.replace(/^[\s,.]+/u, "").replace(/[\s,.]+$/u, "");
  const prefix = timeOfDayPhrase();
  if (!stripped) return `${prefix}.`;
  return `${prefix}, ${stripped.endsWith(".") ? stripped : stripped + "."}`;
}

const lifeEventHeadlines:Record<string,string> = {
  job:"A change at work",
  graduation:"Celebrating a graduation",
  baby:"A growing family",
  marriage:"Getting married",
  retirement:"A transition to retirement",
  relocation:"Moving to a new place",
  promotion:"A promotion at work",
  divorce:"Going through a divorce",
  "home purchase":"Buying a home",
};

function lifeEventHeadline(event:BriefLifeEventRow) {
  const type=event.event_type.trim();
  const description=event.summary.trim();
  const withoutDate=description.replace(/\s*[-–—·]\s*\d{4}-\d{2}-\d{2}\s*$/,"").trim();
  if(withoutDate && withoutDate.toLowerCase()!==type.toLowerCase())return withoutDate;
  return lifeEventHeadlines[type.toLowerCase()] ?? type;
}

function normalizeLifeEvents(raw: unknown): BriefLifeEventRow[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: BriefLifeEventRow[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const client_id = plainText(r.client_id).trim();
    const client_name = plainText(r.client_name).trim();
    const event_type = plainText(r.event_type).trim();
    const event_date = plainText(r.event_date).trim();
    const summary = plainText(r.summary).trim();
    if (
      !client_id ||
      !client_name ||
      !event_type ||
      !event_date
    ) {
      continue;
    }
    out.push({
      client_id,
      client_name,
      event_type,
      event_date,
      summary: sanitizeProseLite(summary),
    });
    if (out.length >= 6) break;
  }
  return out;
}

function coerceBriefItem(it: BriefItem): BriefItem {
  const original = plainText(it.headline).trim();
  const datedEvent = /^(.+?)\s*[-–—]\s*\d{4}-\d{2}-\d{2}$/.exec(original);
  const client = plainText(it.client_name).trim();
  const headline = datedEvent && client
    ? (datedEvent[1]?.toLowerCase() === "job" ? "Check in with " + client + " about their work" :
      client + " · Follow up on " + datedEvent[1]?.toLowerCase())
    : original;
  return {
    ...it,
    conversation_opener:formatBriefDates(plainText(it.conversation_opener)).trim() || undefined,
    headline: formatBriefDates(headline),
    why: formatBriefDates(plainText(it.why)),
    suggested_action: formatBriefDates(plainText(it.suggested_action)),
    client_id:
      it.client_id != null && plainText(it.client_id as unknown).trim() !== ""
        ? plainText(it.client_id as unknown).trim()
        : undefined,
    client_name:
      it.client_name != null &&
      plainText(it.client_name as unknown).trim() !== ""
        ? plainText(it.client_name as unknown).trim()
        : undefined,
    right_now_cta:
      it.right_now_cta != null
        ? plainText(it.right_now_cta as unknown).trim() || undefined
        : undefined,
  };
}

function normalizeBrief(raw: Brief | null): Brief | null {
  if (!raw) return null;

  const lifeRows = normalizeLifeEvents(raw.recent_life_events);
  /** Agent JSON often omits `items` or sends a non-array — never propagate undefined. */
  const itemsArray = Array.isArray(raw.items) ? raw.items : [];

  if (!itemsArray.length) {
    const next: Brief = {
      ...raw,
      items: [],
      greeting: repairGreeting(plainText(raw.greeting)),
      signoff: plainText(raw.signoff),
    };
    if (lifeRows !== undefined) next.recent_life_events = lifeRows;
    else delete next.recent_life_events;
    return next;
  }

  let idx: number | undefined = raw.right_now_index;
  if (typeof idx === "string") {
    idx = Number.parseInt(idx, 10);
  }
  if (idx !== 0 && idx !== 1 && idx !== 2) idx = 0;
  if (!itemsArray[idx]) idx = 0;
  const ob = raw.older_backlog;
  const summaryLine = ob ? plainText(ob.summary as unknown).trim() : "";
  const olderBacklog =
    ob &&
    typeof ob.task_count === "number" &&
    Number.isFinite(ob.task_count) &&
    ob.task_count > 0 &&
    summaryLine.length > 0
      ? { task_count: Math.floor(ob.task_count), summary: summaryLine }
      : undefined;
  const coercedItems = itemsArray.map(item => {
    const normalized = coerceBriefItem(item);
    const milestone = lifeRows?.find(event => event.client_id === normalized.client_id &&
      [event.event_type, event.client_name + " · " + event.event_type].some(label => label.toLowerCase() === normalized.headline.trim().toLowerCase()));
    return milestone ? {...normalized, ...lifeEventItem(milestone)} : normalized;
  });
  const next: Brief = {
    ...raw,
    items: coercedItems,
    right_now_index: idx as 0 | 1 | 2,
    greeting: repairGreeting(plainText(raw.greeting)),
    signoff: plainText(raw.signoff),
  };
  if (olderBacklog !== undefined) next.older_backlog = olderBacklog;
  else delete next.older_backlog;
  if (lifeRows !== undefined) next.recent_life_events = lifeRows;
  else delete next.recent_life_events;
  return next;
}

function resolveHeroIndex(brief: Brief): number {
  const preferred = brief.right_now_index ?? 0;
  const snooze = readRightNowSnooze();
  const items = brief.items ?? [];
  const order = [preferred, 0, 1, 2].filter((v, i, a) => a.indexOf(v) === i);
  for (const i of order) {
    const item = items[i];
    if (!item) continue;
    const key = briefItemKey(item);
    if (snooze && snooze.itemKey === key && Date.now() < snooze.until) {
      continue;
    }
    return i;
  }
  return preferred;
}

export function MorningBrief() {
  const {
    narrative, briefSnapshot,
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
  const { supported: voiceSupported, speaking, play, stop } =
    useSpokenNarration();
  const [snoozeTick, setSnoozeTick] = useState(0);
  const [sheet, setSheet] = useState<{
    clientId: string;
    name?: string;
  } | null>(null);
  const [backlogOpen, setBacklogOpen] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const t = window.setTimeout(() => {
      if (cancelled) return;
      void start("/api/brief", {});
    }, AGENT_STAGGER_MS.brief);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
      cancel();
    };
  }, [cancel, start]);

  useEffect(() => {
    const fn = () => {
      reset();
      // ?refresh=1 bypasses the daily section cache so the agent
      // re-runs and overwrites the snapshot.
      void start("/api/brief?refresh=1", {});
    };
    window.addEventListener(HORIZON_REFRESH_BRIEF, fn);
    return () => window.removeEventListener(HORIZON_REFRESH_BRIEF, fn);
  }, [reset, start]);

  const brief = useMemo(
    () => normalizeBrief(tryParseJson<Brief>(narrative || briefSnapshot)),
    [narrative, briefSnapshot]
  );
  const isLoading = state === "streaming" && !brief;
  const isComplete = Boolean(brief) && state !== "error";
  const briefParseFailed =
    state === "done" && !error && !brief;

  const heroIndex = useMemo(() => {
    void snoozeTick;
    return brief ? resolveHeroIndex(brief) : 0;
  }, [brief, snoozeTick]);

  const heroItem = brief?.items?.[heroIndex];

  const spokenText = useMemo(() => {
    const b = normalizeBrief(tryParseJson<Brief>(narrative || briefSnapshot));
    return b ? briefToSpokenText(b) : "";
  }, [narrative, briefSnapshot]);

  function toggleVoice() {
    if (speaking) stop();
    else play(spokenText);
  }

  const onSnooze = useCallback(() => {
    if (!heroItem) return;
    writeRightNowSnooze(briefItemKey(heroItem), 3_600_000);
    setSnoozeTick((n) => n + 1);
  }, [heroItem]);

  const greeting = plainText(brief?.greeting);
  const { lead, rest } = splitGreeting(greeting);
  const [moreLife,setMoreLife]=useState(false);
  const [contactsId,setContactsId] = useState<string|null>(null);

  const extraBrief = brief && <details className="obs-context"><summary>More from the brief</summary>
      {isComplete && heroItem && (
        <div className="relative mt-4">
          <GhostPrompt
            key={briefItemKey(heroItem)}
            text="Why is this Right Now item the right first move?"
            context={`The banker is viewing the morning brief.\n${rightNowGhostAskContext(heroItem)}`}
          />
        </div>
      )}

      {heroItem && brief?.signoff && (
        <div className="relative mt-8 max-w-prose text-[13px] italic leading-relaxed text-text-muted">
          {brief.signoff}
        </div>
      )}

      {brief?.older_backlog && brief.older_backlog.task_count > 0 && (
        <div className="relative mt-8 rounded-xl border border-border-soft bg-surface">
          <button
            type="button"
            onClick={() => setBacklogOpen((o) => !o)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-surface2"
            aria-expanded={backlogOpen}
          >
            <span className="text-[11px] font-medium uppercase tracking-[0.18em] text-text-muted">
              Older backlog{" "}
              <span className="tabular-nums text-text/90">
                ({brief.older_backlog.task_count})
              </span>
            </span>
            <ChevronDown
              size={16}
              className={cn(
                "shrink-0 text-text-muted/70 transition-transform duration-fast",
                backlogOpen && "rotate-180"
              )}
              aria-hidden
            />
          </button>
          {backlogOpen && (
            <div className="border-t border-border-soft/50 px-4 pb-4 pt-1 animate-fade-in">
              <p className="max-w-prose text-[13px] leading-relaxed text-text-muted">
                {brief.older_backlog.summary}
              </p>
              <p className="mt-2 text-[11px] text-text-muted/60">
                Not part of today&apos;s top three — triage when you have
                bandwidth.
              </p>
            </div>
          )}
        </div>
      )}

      </details>;

  return (
    <div className="relative" data-horizon-section="brief">
      <div
        className="pointer-events-none absolute -inset-x-8 -top-24 h-[280px] bg-hero-glow drift"
        aria-hidden
      />

      <span className="label"><StudyGlyph kind="brief"/>Morning brief / Right now</span>

      <div hidden={Boolean(greeting)} className="relative mt-6 font-display text-[42px] leading-[1.04] tracking-tight text-text text-balance md:text-[56px]">
        {greeting ? (
          <>
            <span className="text-sheen">{lead}</span>
            {rest && <span className="text-accent-sheen">{rest}</span>}
            {state === "streaming" && (
              <span className="ml-1 inline-block h-[0.9em] w-[3px] translate-y-[6px] animate-pulse bg-accent" />
            )}
          </>
        ) : isLoading ? (
          <div className="flex flex-col gap-3">
            <span className="inline-block h-[0.9em] w-[70%] max-w-[480px] rounded-md shimmer" />
            <span className="inline-block h-[0.9em] w-[45%] max-w-[320px] rounded-md shimmer" />
          </div>
        ) : error ? (
          <span className="text-[28px] text-text-muted md:text-[32px]">
            {error}
          </span>
        ) : briefParseFailed ? (
          <div className="flex max-w-xl flex-col gap-4">
            <span className="text-[22px] leading-snug text-text md:text-[26px]">
              Morning brief didn&apos;t load — the response wasn&apos;t readable
              JSON after the agent finished.
            </span>
            <button
              type="button"
              className="w-fit rounded-xl border border-border-soft px-4 py-2.5 text-[13px] font-medium text-text transition hover:border-accent/45 hover:bg-surface2/60"
              onClick={() => {
                window.dispatchEvent(new CustomEvent(HORIZON_REFRESH_BRIEF));
              }}
            >
              Retry brief
            </button>
          </div>
        ) : (
          "Ready."
        )}
      </div>

      {heroItem && (
        <section
          className="brief-story"
          aria-labelledby="right-now-heading"
        >
          <h2 id="right-now-heading">
            <BriefRichText
              text={heroItem.headline}
              clientId={heroItem.client_id}
              clientName={heroItem.client_name}
              entityLinks={heroItem.entity_links}
              probeCoListedNames
            />
          </h2>
          <p>
            <BriefRichText
              text={heroItem.why}
              clientId={heroItem.client_id}
              clientName={heroItem.client_name}
              entityLinks={heroItem.entity_links}
              probeCoListedNames
            />
          </p>
          <div className="actions">
            <button type="button" className="primary" disabled={!heroItem.client_id} onClick={()=>heroItem.client_id && void dispatchAction({kind:"prep",label:"Prepare a Call",clientId:heroItem.client_id,clientName:heroItem.client_name,meetingHint:heroItem.why || heroItem.headline})}><StudyGlyph kind="call"/>Prepare a Call</button>
            <button type="button" disabled={!heroItem.client_id} aria-expanded={!!contactsId && contactsId===heroItem.client_id} onClick={()=>setContactsId(id=>id===heroItem.client_id?null:heroItem.client_id ?? null)}>View Contacts</button>
            <button type="button" onClick={onSnooze}>Snooze 1 Hour</button>
          </div>
          {contactsId && contactsId===heroItem.client_id && <BriefContacts id={contactsId} onOpen={(clientId,name)=>setSheet({clientId,name})}/>}

          {(heroItem.suggested_action || heroItem.conversation_opener) && (
            <div className="brief-prep"><h3>{heroItem.conversation_opener ? "Conversation opener" : "Suggested next step"}</h3><blockquote>
              <BriefRichText
                text={heroItem.conversation_opener || heroItem.suggested_action}
                clientId={heroItem.client_id}
                clientName={heroItem.client_name}
                entityLinks={heroItem.entity_links}
                probeCoListedNames
              />
            </blockquote>{heroItem.client_id && heroItem.client_name && <div className="brief-record"><small>Related client</small><button onClick={()=>setSheet({clientId:heroItem.client_id!,name:heroItem.client_name})}>{heroItem.client_name}</button></div>}</div>
          )}

          <details key={briefItemKey(heroItem)}>
            <summary>Sources and context</summary>
            <div>
                {heroItem.sources && heroItem.sources.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-text-muted/80">
                    {heroItem.sources.map((s) => (
                      <span
                        key={s}
                        className="rounded border border-border-soft px-1.5 py-0.5"
                      >
                        {mcpServerName(s === "salesforce_crm" ? "platform.sobject-reads" : s === "data_360" ? "data.data-cloud-queries" : s)}
                      </span>
                    ))}
                  </div>
                )}
                <p className="text-[12px] text-text-muted/80">
                  Full MCP trace for this brief is in the reasoning trail below.
                </p>
              </div>
            {extraBrief}


          </details>
        </section>
      )}

      {!heroItem && brief?.signoff && <p className="relative mt-4 text-text-muted">{brief.signoff}</p>}
      {!heroItem && brief?.older_backlog && extraBrief}

      {isComplete && brief && document.getElementById("life") && createPortal(
        <section
          aria-labelledby="recent-life-events-heading">
          <div className="head"><h2 id="recent-life-events-heading"><StudyGlyph kind="life"/>Recent life events</h2></div>
          {brief.recent_life_events?.length ? (
            <div className="event-grid">{brief.recent_life_events.slice(0,moreLife?undefined:3).map(ev => {
              const mark = /home|house|mortgage/i.test(ev.event_type) ? "home" : /school|graduat|educat/i.test(ev.event_type) ? "education" : /job|employ|career/i.test(ev.event_type) ? "career" : "life";
              return <article key={ev.client_id+ev.event_date+ev.event_type} className={`milestone ${mark==="career"?"gold":mark==="education"?"lilac":"jade"}`}>
                <div className="milestone-mark"><StudyGlyph kind={mark}/></div>
                <div className="milestone-info"><time dateTime={ev.event_date}>{Number.isNaN(Date.parse(ev.event_date))?ev.event_date:new Date(ev.event_date).toLocaleDateString("en-US",{month:"short",day:"numeric",timeZone:"UTC"})}</time><h3>{lifeEventHeadline(ev)}</h3><p>                    <button
                      type="button"
                      onClick={() => {
                        dispatchHorizonFocusClient({
                          name: ev.client_name,
                          clientId: ev.client_id,
                        });
                        setSheet({
                          clientId: ev.client_id,
                          name: ev.client_name,
                        });
                      }}
                      className="text-left text-[15px] font-semibold tracking-tight text-text underline decoration-border-soft decoration-1 underline-offset-[5px] transition hover:decoration-accent hover:text-accent"
                    >
                      {ev.client_name}
                    </button>
</p></div>
              </article>;
            })}</div>
          ) : (
            <p className="mt-4 max-w-prose text-[13px] leading-relaxed text-text-muted">
              {brief.recent_life_events
                ? "No life events were found for this portfolio in the past 180 days or the next 365 days."
                : "Salesforce life events could not be loaded."}{" "}
              <button
                type="button"
                className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
                onClick={() => {
                  window.dispatchEvent(new CustomEvent(HORIZON_REFRESH_BRIEF));
                }}
              >
                Retry brief
              </button>
            </p>
          )}
          {(brief.recent_life_events?.length ?? 0)>3 && <button onClick={()=>setMoreLife(!moreLife)}>{moreLife?"Show fewer":"View all life events"}</button>}
          <ReasoningTrail component="Recent life events"
            steps={steps.filter(step => /life[ _-]?event/i.test(step.tool + " " + JSON.stringify(step.input)))}
            note="Salesforce reads used to find life events for this portfolio."/>
        </section>, document.getElementById("life")!
      )}

      {/* B-1 — "Also today" items are collapsed into the Priority Queue
          below. Keeping both here created vertical redundancy (same
          backing data, two renderings). The Morning Brief now stays
          focused on the single Right-Now hero; everything else lives in
          the Priority Queue. */}

      {!brief && state === "streaming" && (
        <div className="relative mt-10 space-y-4">
          <div className="h-5 w-[85%] rounded shimmer" />
          <div className="h-5 w-[72%] rounded shimmer" />
          <div className="h-5 w-[60%] rounded shimmer" />
        </div>
      )}

      <div className="brief-utilities">
        {voiceSupported && isComplete && spokenText && <button onClick={toggleVoice}>{speaking ? "Stop narration" : "Listen to brief"}</button>}
        {(steps.length > 0 || iterationUsage.length > 0 || usage) && (<>
          <ReasoningTrail component="Morning brief" inferenceMeta={inferenceMeta}
            steps={steps}
            usage={usage} iterationUsage={iterationUsage}
            defaultOpen={false}
          />
        </>)}
      </div>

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

function extractNameHint(headline: string | undefined | null): string | undefined {
  if (!headline || typeof headline !== "string") return undefined;
  const m = headline.match(
    /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\b/
  );
  return m?.[1]?.trim();
}

function splitGreeting(greeting: unknown): { lead: string; rest: string } {
  const g = plainText(greeting);
  if (!g) return { lead: "", rest: "" };
  const idx = g.indexOf(",");
  if (idx === -1 || idx >= g.length - 1) {
    return { lead: g, rest: "" };
  }
  return {
    lead: g.slice(0, idx + 1) + " ",
    rest: g.slice(idx + 1).trim(),
  };
}

function briefToSpokenText(brief: Brief): string {
  const intro = brief.greeting?.trim() ?? "";
  const ordinals = ["First", "Second", "Third", "Fourth", "Fifth"];
  const bodyLines = (brief.items ?? []).map((item, i) => {
    const lead = ordinals[i] ?? `Item ${i + 1}`;
    if (!item || typeof item !== "object") return `${lead}:`;
    const o = item as unknown as Record<string, unknown>;
    const parts = [o.headline, o.why, o.suggested_action]
      .filter((x) => x !== undefined && x !== null && String(x).trim() !== "")
      .map((s) => String(s).trim());
    return `${lead}: ${parts.join(" ")}`;
  });
  const lifeLines =
    brief.recent_life_events?.map((ev) =>
      [
        "Life event",
        ev.client_name,
        lifeEventHeadline(ev),
        ev.event_date,
      ].join(". ")
    ) ?? [];
  const outro = brief.signoff?.trim() ?? "";
  return [intro, ...bodyLines, ...lifeLines, outro].filter(Boolean).join(" ");
}
