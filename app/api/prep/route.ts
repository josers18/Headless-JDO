import { workspaceRuntime } from "@/lib/salesforce/workspaceRuntime";
import { bookQueries } from "@/lib/salesforce/bookQueries";
import type { SseEvent } from "@/lib/sse/stream";
import { NextRequest } from "next/server";
import { ensureFreshToken, getSessionId, resolveBankerDisplayName } from "@/lib/salesforce/token";
import { runAgentWithMcp } from "@/lib/llm/provider";
import { SYSTEM_PROMPT } from "@/lib/prompts/system";
import { prepPrompt } from "@/lib/prompts/prep";
import { makeSseStream, sendInferenceMeta, forwardAgentEvent } from "@/lib/sse/stream";
import { log, correlationId } from "@/lib/log";
import { optionalEnv } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function showOpenTasks(clientId: string, send: (event: SseEvent) => void) {
  if (!/^001[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(clientId)) return;
  const soql = "SELECT Subject, Status, ActivityDate FROM Task WHERE AccountId='" + clientId +
    "' AND IsClosed=false ORDER BY ActivityDate ASC NULLS LAST LIMIT 3";
  const callId = crypto.randomUUID(), started = Date.now();
  const meta = {callId,server:"salesforce_crm" as const,tool:"Read open call-prep tasks"};
  send({...meta,type:"tool_use",input:{soql}});
  try {
    const [result] = await bookQueries(()=>[soql]);
    if (result?.call.status !== "ok") throw Error("Task query failed");
    const preview = result.records.map(task=>[task.Subject, task.Status, task.ActivityDate].filter(Boolean).join(" · ")).join("\n") || "No open tasks found for this account.";
    send({...meta,type:"tool_result",durationMs:Date.now()-started,preview});
  } catch {
    send({...meta,type:"tool_result",durationMs:Date.now()-started,is_error:true,preview:"Open tasks could not be retrieved."});
  }
}

/**
 * C-2 — /api/prep. Given a clientId (and optionally a clientName + reason),
 * stream a focused pre-call briefing. The banker fires Prep me from any
 * surface and this single endpoint answers for all of them.
 */
export async function POST(req: NextRequest) {
  const cid = correlationId();
  const token = await ensureFreshToken();
  if (!token) return new Response("unauthenticated", { status: 401 });
  const bankerUserId = token.user_id ?? optionalEnv("DEMO_BANKER_USER_ID", "unknown");
  const sessionId = await getSessionId();

  let body: { clientId?: string; clientName?: string; reason?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return new Response("bad request", { status: 400 });
  }

  const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
  if (!clientId) {
    return new Response("clientId required", { status: 400 });
  }

  const prompt = prepPrompt({
    clientId,
    clientName:
      typeof body.clientName === "string" && body.clientName.trim()
        ? body.clientName.trim()
        : undefined,
    bankerName: resolveBankerDisplayName(token),
    reason:
      typeof body.reason === "string" && body.reason.trim()
        ? body.reason.trim()
        : undefined,
  });

  log.info("prep.start", { cid, clientId });

  return makeSseStream(async (send) => {
    send({type:"provider_progress",text:"Opening the call briefing…"});
    const tasks = (await workspaceRuntime("prep"))?.mode === "models" ? Promise.resolve() : showOpenTasks(clientId,send);
    let streamed = false;
    const started = Date.now();
    try {
      const result = await runAgentWithMcp({
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: prompt }],
        salesforceToken: token.access_token,
        userId: bankerUserId,
        sessionId,
        accountId:clientId,
        route: "prep",
        maxIterations: 14,
        routeHint: "prep",
        onEvent: (event) => {
          if (event.type === "iteration_start") {
            send({type:"provider_progress",text:"Waiting for the model · turn " + event.iteration});
          }
          if (event.type === "text_delta" && event.text?.trim()) streamed = true;
          forwardAgentEvent(send, event);
        },
      });
      if (!result.text.trim()) {
        send({type:"error",message:"The model finished without returning a call brief. Retry the briefing or choose another prep model in Settings."});
        return;
      }
      if (!streamed) send({type:"text_delta",text:result.text});
      sendInferenceMeta(send, result.inferenceBackend, result.usage.model);
      log.info("prep.done", {
        cid,
        clientId,
        iterations: result.iterations,
        tools: result.toolCalls.length,
      });
    } catch (error) {
      log.warn("prep.failed", {cid,elapsedMs:Date.now()-started,errorType:error instanceof Error ? error.name : "unknown",status:(error as {status?:number})?.status});
      throw error;
    } finally {
      await tasks;
    }
  });
}
