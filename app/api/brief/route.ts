import { crmReadTrail } from "@/lib/serverActivity";
import { withJdoReadSession } from "@/lib/mcp/jdoOperations";
import { parseMorningBrief } from "@/lib/morningBriefResult";
import { loadMorningBriefRecords } from "@/lib/salesforce/morningBriefRecords";
import { selectedPortfolio } from "@/lib/salesforce/portfolioOwner";
import { NextRequest } from "next/server";
import { ensureFreshToken, getSessionId, resolveBankerDisplayName } from "@/lib/salesforce/token";
import { runAgentWithMcp } from "@/lib/llm/provider";
import { SYSTEM_PROMPT } from "@/lib/prompts/system";
import { morningBriefPrompt } from "@/lib/prompts/morning-brief";
import { makeCacheableSseStream, sendInferenceMeta, forwardAgentEvent } from "@/lib/sse/stream";
import { localDayInTz } from "@/lib/sse/sectionCache";
import { log, correlationId } from "@/lib/log";
import { optionalEnv } from "@/lib/utils";
import { hourInTimeZone } from "@/lib/signoffPolicy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const cid = correlationId();
  const token = await ensureFreshToken();
  if (!token) return new Response("unauthenticated", { status: 401 });
  const bypass = req.nextUrl.searchParams.get("refresh") === "1";

  const now = new Date();
  // why: Heroku dynos run in UTC, so raw toLocaleTimeString() was
  // stamping e.g. "4:00 AM" into the brief context on what is actually
  // 11:00 PM ET the prior day — the model then wrote signoffs like
  // "good morning" when the banker was ending their day. Force the
  // banker's intended zone via an env var. Defaults to America/New_York
  // which fits the demo; swap via DEMO_BANKER_TZ for any other TZDB name.
  const tz = optionalEnv("DEMO_BANKER_TZ", "America/New_York");
  const localHour24 = hourInTimeZone(now, tz);
  const viewing=await selectedPortfolio(token.user_id);
  const bankerUserId =
    viewing?.id ?? token.user_id ?? optionalEnv("DEMO_BANKER_USER_ID", "unknown");
  const sessionId = await getSessionId();
  const context = {
    bankerName: viewing?.name ?? resolveBankerDisplayName(token),
    bankerUserId,
    localHour24,
    localTime: now.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
      timeZone: tz,
    }),
    dayOfWeek: now.toLocaleDateString([], {
      weekday: "long",
      timeZone: tz,
    }),
    date: now.toLocaleDateString([], {
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: tz,
    }),
  };

  log.info("brief.start", { cid, bypass });

  return makeCacheableSseStream(
    {
      route: "brief",
      bankerUserId,
      localDay: localDayInTz(now, tz),
      bypass,
    },
    async (send) => withJdoReadSession(async () => {
      const band = localHour24 < 12 ? "Good morning" : localHour24 < 18 ? "Good afternoon" : "Good evening";
      const greeting = band + ", " + context.bankerName.trim().split(/\s+/)[0] + ".";
      const started = Date.now();
      const {incomplete, ...records} = await crmReadTrail.run(send, () => loadMorningBriefRecords(token.access_token, bankerUserId, greeting, req.signal));
      const preview = {...records, items:records.items.slice(0,3)};
      send({type: "brief_snapshot", text: JSON.stringify(preview)});
      log.info("brief.records_ready", {cid, elapsedMs: Date.now() - started, items: records.items.length});
      let brief = preview;
      let enrichmentFailed = false;
      try {
        const result = await runAgentWithMcp({
          system: SYSTEM_PROMPT,
          messages: [{role: "user", content: morningBriefPrompt({...context, records})}],
          preloadedBrief: preview,
          salesforceToken: token.access_token,
          userId: token.user_id ?? bankerUserId,
          sessionId,
          route: "brief",
          maxIterations: 3,
          maxTokens: 1800,
          routeHint: "morning-brief",
          onEvent: e => {
            if (e.type !== "text_delta" && e.type !== "error") forwardAgentEvent(send, e);
          },
        });
        sendInferenceMeta(send, result.inferenceBackend, result.usage.model);
        const enriched = parseMorningBrief(result.text);
        if (enriched && (enriched.items.length || !records.items.length)) brief = enriched;
        else enrichmentFailed = true;
      } catch (error) {
        enrichmentFailed = true;
        req.signal.throwIfAborted();
        log.warn("brief.enrichment_unavailable", {cid, kind: error instanceof Error ? error.name : "unknown"});
      }
      brief.greeting = greeting;
      brief.recent_life_events = records.recent_life_events;
      send({type: "text_delta", text: JSON.stringify(brief)});
      if (enrichmentFailed || incomplete) return false as const;
    })
  );
}
