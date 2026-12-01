import { selectedPortfolio } from "@/lib/salesforce/portfolioOwner";
import { NextRequest } from "next/server";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { ensureFreshToken, getSessionId } from "@/lib/salesforce/token";
import { runAgentWithMcp } from "@/lib/llm/provider";
import { SYSTEM_PROMPT } from "@/lib/prompts/system";
import { askAnythingPrompt } from "@/lib/prompts/ask-anything";
import { makeSseStream, sendInferenceMeta, forwardAgentEvent } from "@/lib/sse/stream";
import { log, correlationId } from "@/lib/log";
import { optionalEnv } from "@/lib/utils";
import { askThreadSnapshot, restoreAskHistory, validateAskThreadMessages } from "@/lib/ask/thread";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AskBody = {
  profileAccountId?: string;
  signalId?: string;
  messages?: unknown;
  q?: string;
  context?: string;
  /** Client sets when the submission came from a GhostPrompt (Onyx routing). */
  source?: unknown;
};

export async function POST(req: NextRequest) {
  const cid = correlationId();
  const body = (await req.json().catch(() => ({}))) as AskBody;

  let seedMessages: ChatCompletionMessageParam[];

  if (Array.isArray(body.messages) && body.messages.length > 0) {
    const v = validateAskThreadMessages(body.messages);
    if (!v.ok) {
      return new Response(v.error, { status: 400 });
    }
    seedMessages = [...restoreAskHistory(v.messages.slice(0, -1)), v.messages[v.messages.length - 1]!];
  } else {
    const q = (typeof body.q === "string" ? body.q : "").trim();
    if (!q) return new Response("missing messages or q", { status: 400 });
    seedMessages = [{ role: "user", content: q }];
  }

  const token = await ensureFreshToken();
  if (!token) return new Response("unauthenticated", { status: 401 });

  const viewing=await selectedPortfolio(token.user_id);
  const bankerUserId =
    viewing?.id ?? token.user_id ?? optionalEnv("DEMO_BANKER_USER_ID", "unknown");
  const sessionId = await getSessionId();

  const last = seedMessages[seedMessages.length - 1];
  const rawUtterance =
    last && last.role === "user" && typeof last.content === "string"
      ? last.content
      : "";

  const priorSeed = seedMessages.slice(0, -1);
  const hasPriorToolContext = priorSeed.some(
    (m: ChatCompletionMessageParam) => m.role === "tool"
  );

  const scrollContext =
    typeof body.context === "string" ? body.context.trim() : "";

  const messagesForApi: ChatCompletionMessageParam[] = [
    ...priorSeed,
    {
      role: "user",
      content: askAnythingPrompt(rawUtterance.trim(), {
        bankerUserId,
        hasPriorToolContext,
        scrollContext: scrollContext || undefined,
      }),
    },
  ];

  const forceFirstToolCall = !hasPriorToolContext;

  const fromGhostClick = body.source === "ghost";

  log.info("ask.start", {
    cid,
    turns: messagesForApi.length,
    banker: bankerUserId,
    forceFirstToolCall,
    fromGhost: fromGhostClick,
  });

  return makeSseStream(async (send) => {
    if (body.signalId) send({type:"provider_progress",text:"Opening the signal investigation…"});
    const result = await runAgentWithMcp({
      system: SYSTEM_PROMPT,
      messages: messagesForApi,
      salesforceToken: token.access_token,
      userId: token.user_id ?? bankerUserId,
      sessionId,
      route: "ask",
      accountId: typeof body.profileAccountId === "string" && /^001[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(body.profileAccountId) ? body.profileAccountId : undefined,
      signalId: typeof body.signalId === "string" && /^(500|00T|006)[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(body.signalId) ? body.signalId : undefined,
      signalQuestion:rawUtterance,
      maxIterations: 12,
      forceFirstToolCall,
      routeHint: fromGhostClick ? "ghost-ask" : undefined,
      onEvent: (e) => {
        if(body.signalId && e.type === "iteration_start") send({type:"provider_progress",text:"Reviewing the evidence · model turn "+e.iteration});
        forwardAgentEvent(send, e);
      },
    });
    sendInferenceMeta(send, result.inferenceBackend, result.usage.model);
    send({ type: "thread_snapshot", messages: askThreadSnapshot(seedMessages, result.transcript) });
    log.info("ask.done", {
      cid,
      iterations: result.iterations,
      tools: result.toolCalls.length,
    });
  });
}
