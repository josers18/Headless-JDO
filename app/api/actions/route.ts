import { NextRequest, NextResponse } from "next/server";
import { ensureFreshToken } from "@/lib/salesforce/token";
import { runAgentWithMcp } from "@/lib/llm/provider";
import { SYSTEM_PROMPT } from "@/lib/prompts/system";
import type { DraftAction } from "@/types/horizon";
import { log, correlationId } from "@/lib/log";
import {workspaceRuntime} from "@/lib/salesforce/workspaceRuntime";
import {createApprovedTask} from "@/lib/salesforce/approvedTask";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ExecuteBody {
  action: DraftAction;
}

// POST /api/actions — execute an already-drafted action. Horizon drafts via
// the LLM, but execution is a separate confirm-then-commit step (CLAUDE.md §7
// rule 7). We pass the draft back to the MCP-enabled agent with an explicit
// "EXECUTE" instruction so the mutating tool call happens under the banker's
// OAuth token against salesforce_crm.
export async function POST(req: NextRequest) {
  const cid = correlationId();
  const token = await ensureFreshToken();
  if (!token)
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as ExecuteBody | null;
  if (!body?.action)
    return NextResponse.json(
      { error: "missing action in body" },
      { status: 400 }
    );

  const { action } = body;
  log.info("actions.execute.start", {
    cid,
    kind: action.kind,
    target: action.target_object,
  });

  const instruction = `EXECUTE this approved draft via salesforce_crm. Do NOT ask for confirmation — the banker has already approved it. After the write succeeds, return ONLY JSON: {"status":"ok","id":"<sf record id>"}.

Approved draft:
${JSON.stringify(action, null, 2)}`;

  try {
    if((await workspaceRuntime())?.mode==="coworker" && action.kind==="task" && action.target_object==="Account")return await createApprovedTask(action);
    const res = await runAgentWithMcp({
      route:"approved-action",
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: instruction }],
      salesforceToken: token.access_token,
      maxIterations: 4,
      maxTokens: 1024,
    });

    // Only acknowledge a record ID present in a successful CRM mutation result.
    // An agent's summary alone is insufficient evidence that Salesforce wrote it.
    let reported: { status?: string; id?: string } = {};
    try { reported = JSON.parse(res.text.trim()) ?? {}; } catch { /* Unconfirmed below. */ }
    const recordId = typeof reported.id === "string" ? reported.id : "";
    const confirmed = reported.status === "ok" && /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(recordId)
      && res.toolCalls.some(call => call.server === "salesforce_crm" && !call.isError
        && ["createSobjectRecord", "updateSobjectRecord", "updateRelatedRecord"].includes(call.tool)
        && new RegExp(`\\b${recordId}\\b`).test(call.preview));
    if (!confirmed) {
      log.warn("actions.execute.unconfirmed", { cid, tools: res.toolCalls.length });
      return NextResponse.json({ error: "Confirmation unavailable. Check the Salesforce record before retrying.", correlationId: cid }, { status: 409 });
    }
    const text = JSON.stringify({ status: "ok", id: recordId });
    log.info("actions.execute.ok", {
      cid,
      iters: res.iterations,
      tools: res.toolCalls.length,
    });
    return NextResponse.json({
      result: text,
      inference_backend: res.inferenceBackend,
      model: res.usage.model,
      toolCalls: res.toolCalls.map((c) => ({
        server: c.server,
        tool: c.tool,
        isError: c.isError,
      })),
    });
  } catch (e) {
    log.error("actions.execute.failed", { cid, err: String(e) });
    return NextResponse.json(
      { error: "execute failed", detail: String(e) },
      { status: 500 }
    );
  }
}
