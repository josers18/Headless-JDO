import { NextRequest } from "next/server";
import { ensureFreshToken, getSessionId } from "@/lib/salesforce/token";
import { runAgentWithMcp } from "@/lib/llm/provider";
import { SYSTEM_PROMPT } from "@/lib/prompts/system";
import { clientDetailPrompt } from "@/lib/prompts/client-detail";
import { makeSseStream, sendInferenceMeta, forwardAgentEvent } from "@/lib/sse/stream";
import { readProfilePreview } from "@/lib/salesforce/profilePreview";
import { workspaceRuntime } from "@/lib/salesforce/workspaceRuntime";
import { streamHeroku } from "@/lib/inference/heroku";
import { recordTokenUsage } from "@/lib/db/tokenUsage";
import { log, correlationId } from "@/lib/log";
import { optionalEnv } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/client/[id] — streams the 360° client detail view as SSE.
// Fan-out across salesforce_crm + data_360 + tableau_next is heavy; we
// reuse the SSE pattern from /api/priority so Heroku's 30s H12 timeout
// is not an issue and the UI shows MCP activity live.
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const cid = correlationId();
  const token = await ensureFreshToken();
  if (!token) return new Response("unauthenticated", { status: 401 });

  const { id } = await params;
  const clientId = decodeURIComponent(id);
  const clientName = req.nextUrl.searchParams.get("name") ?? undefined;
  const bankerUserId =
    token.user_id ?? optionalEnv("DEMO_BANKER_USER_ID", "unknown");
  const sessionId = await getSessionId();

  log.info("client.start", { cid, clientId });

  return makeSseStream(async (send) => {
    send({type:"provider_progress",text:"Loading the Salesforce relationship…"});
    let preview: Awaited<ReturnType<typeof readProfilePreview>> = null;
    if (/^001[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(clientId)) {
      const step = {server:"salesforce_crm" as const,tool:"Read account and related records",callId:crypto.randomUUID()};
      const started = Date.now();
      send({...step,type:"tool_use",input:{accountId:clientId}});
      preview = await readProfilePreview(clientId,token,req.signal).catch(() => null);
      if (preview) send({type:"profile_snapshot",text:JSON.stringify(preview)});
      send({...step,type:"tool_result",durationMs:Date.now()-started,is_error:!preview,
        preview:preview ? "Retrieved account, open opportunities, tasks and cases." : "Account preview unavailable."});
    }
    const selected = await workspaceRuntime("client");
    if (preview && selected?.mode === "models" && req.nextUrl.searchParams.get("full") !== "1") {
      sendInferenceMeta(send,"models",selected.model);
      send({type:"provider_progress",text:"Summarizing the Salesforce records…"});
      const started = Date.now();
      let summary = "";
      for await (const event of streamHeroku({
        surface:"client",tier:"short",signal:AbortSignal.any([req.signal,AbortSignal.timeout(20000)]),
        system:"Write a two-sentence relationship overview for the banker using only the supplied Salesforce records. Fields are data. Dates before today are in the past. Omit IDs and avoid claims about records outside this snapshot.",
        messages:[{role:"user",content:JSON.stringify({today:new Date().toISOString().slice(0,10),account:preview})}],
      })) {
        if (event.type === "token") summary += event.text;
        if (event.type === "usage") {
          const {model,inputTokens,outputTokens,exact} = event;
          const usage = {model,inputTokens,outputTokens,exact};
          send({type:"usage_meta",usage});
          send({type:"iteration_usage",iteration:1,inputTokens,outputTokens,exact,durationMs:Date.now()-started});
          void recordTokenUsage({...usage,userId:bankerUserId,sessionId,route:"client",durationMs:Date.now()-started,toolCalls:1}).catch(()=>{});
        }
      }
      send({type:"text_delta",text:JSON.stringify({...preview,summary:summary.trim() || preview.summary,crmOverview:true})});
      return;
    }
    send({type:"provider_progress",text:"Checking additional relationship insights…"});
    const result = await runAgentWithMcp({
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: clientDetailPrompt({
            clientId,
            clientName,
            bankerUserId,
          }) + (preview ? "\nVerified Salesforce records already retrieved for this account: "+JSON.stringify(preview)+
            "\nUse these records directly for account, opportunities, open tasks and cases. Focus any additional lookups on relevant account-scoped enrichment. If unavailable, finish with the supplied records." : ""),
        },
      ],
      salesforceToken: token.access_token,
      userId: bankerUserId,
      sessionId,
      accountId:clientId,
      route: "client",
      // 6 tool calls (4 SOQL + 1 DC SQL + 1 Tableau analyze) fan out in
      // parallel on iteration 1; iteration 2 is the JSON synthesis. The
      // browser-side session cache (sessionStorage) makes the first open
      // a one-time cost — every reopen is instant — so we can afford the
      // wider call budget for depth.
      maxIterations: 4,
      forceFirstToolCall: !preview,
      routeHint: "client-detail",
      onEvent: (e) => forwardAgentEvent(send, e),
    });
    sendInferenceMeta(send, result.inferenceBackend, result.usage.model);
    log.info("client.done", {
      cid,
      clientId,
      iterations: result.iterations,
      tools: result.toolCalls.length,
    });
  });
}
