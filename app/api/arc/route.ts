import { selectedPortfolio } from "@/lib/salesforce/portfolioOwner";
import { NextRequest } from "next/server";
import { ensureFreshToken, getSessionId } from "@/lib/salesforce/token";
import { runAgentWithMcp } from "@/lib/llm/provider";
import { SYSTEM_PROMPT } from "@/lib/prompts/system";
import { arcPrompt } from "@/lib/prompts/arc";
import { makeCacheableSseStream, sendInferenceMeta, forwardAgentEvent } from "@/lib/sse/stream";
import { localDayInTz } from "@/lib/sse/sectionCache";
import { log, correlationId } from "@/lib/log";
import { optionalEnv } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const cid = correlationId();
  const token = await ensureFreshToken();
  if (!token) return new Response("unauthenticated", { status: 401 });
  const bypass = req.nextUrl.searchParams.get("refresh") === "1";

  const viewing=await selectedPortfolio(token.user_id);
  const bankerUserId =
    viewing?.id ?? token.user_id ?? optionalEnv("DEMO_BANKER_USER_ID", "unknown");
  const sessionId = await getSessionId();
  const bankerTz = optionalEnv("DEMO_BANKER_TZ", "America/New_York");

  log.info("arc.start", { cid, banker: bankerUserId, bypass });

  return makeCacheableSseStream(
    {
      route: "arc",
      bankerUserId,
      localDay: localDayInTz(new Date(), bankerTz),
      bypass,
    },
    async (send) => {
      const result = await runAgentWithMcp({
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: arcPrompt({ bankerUserId, bankerTz }),
          },
        ],
        salesforceToken: token.access_token,
        userId: token.user_id ?? bankerUserId,
        sessionId,
        route: "arc",
        maxIterations: 6,
        maxTokens: 2048,
        forceFirstToolCall: true,
        routeHint: "arc",
        onEvent: (e) => forwardAgentEvent(send, e),
      });
      sendInferenceMeta(send, result.inferenceBackend, result.usage.model);
      log.info("arc.done", {
        cid,
        iterations: result.iterations,
        tools: result.toolCalls.length,
      });
    }
  );
}
