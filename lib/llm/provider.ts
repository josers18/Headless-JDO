/**
 * lib/llm/provider.ts — unified agent runner.
 *
 * Primary: Claude via Heroku Managed Inference (`INFERENCE_*`).
 * Fallback: optional second deployment (`HEROKU_INFERENCE_ONYX_*`, e.g. Kimi)
 * only if the primary run throws — see `agent.inference.heroku.fallback_kimi`.
 */

import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { graphEvidence } from "@/lib/salesforce/accountDataGraph";
import { coworkerDashboard } from "@/lib/salesforce/coworkerDashboard";
import { bedrockSectionModel, workspaceRuntime } from "@/lib/salesforce/workspaceRuntime";
import { withJdoReadSession } from "@/lib/mcp/jdoOperations";
import { connectMcpClients, type ConnectOptions } from "@/lib/mcp/client";
import { runAgent, type AgentEvent, type AgentRunResult } from "./heroku";
import type { DraftAction, McpServerName } from "@/types/horizon";
import {
  isOnyxInferenceConfigured,
  modelIdFor,
  resolveInferenceBackend,
  type InferenceBackend,
} from "./inferenceClients";
import {
  loadCachedDcMetadata,
  toDcSnapshot,
  toSystemPromptSection as toDcCatalogSection,
} from "@/lib/llm/dcMetadataCache";
import {
  loadCachedSdms,
  toSystemPromptSection as toSdmCatalogSection,
} from "@/lib/llm/tableauSemanticCache";
import { log } from "@/lib/log";
import { recordTokenUsage } from "@/lib/db/tokenUsage";

export type { InferenceBackend } from "./inferenceClients";

export interface RunAgentInput {
  preloadedBrief?: import("@/types/horizon").MorningBrief;
  signalId?: string;
  signalQuestion?: string;
  approvedMutation?: "createSobjectRecord";
  approvedDraft?: DraftAction;
  system: string;
  messages: ChatCompletionMessageParam[];
  salesforceToken: string;
  onEvent?: (e: AgentEvent) => void;
  maxIterations?: number;
  temperature?: number;
  maxTokens?: number;
  /** See `AgentRunArgs.forceFirstToolCall` in lib/llm/heroku.ts. */
  forceFirstToolCall?: boolean;
  /** Optional label for logs (no longer selects a model — primary is always Claude). */
  routeHint?: string;
  /** Force `"onyx"` for Kimi-only runs (tests). Omit for Claude primary + optional Kimi fallback. */
  inferenceBackend?: InferenceBackend;
  /** Banker user id for token-spend attribution. */
  userId?: string;
  accountId?: string;
  /** Login-session id (hz_sid) for token-spend scoping. */
  sessionId?: string;
  /** Route label for token-spend rows (e.g. "ask", "brief"). */
  route?: string;
}

export interface RunAgentOutput {
  text: string;
  toolCalls: Array<{
    server: McpServerName;
    tool: string;
    input: unknown;
    isError: boolean;
    preview: string;
  }>;
  iterations: number;
  transcript: ChatCompletionMessageParam[];
  /** Inference stack that completed this run (usually `heroku`; `onyx` if Kimi fallback succeeded). */
  inferenceBackend: InferenceBackend;
  usage: {
    model: string;
    inputTokens: number;
    outputTokens: number;
    exact: boolean;
  };
}

function withInferenceBackend(
  result: AgentRunResult,
  inferenceBackend: InferenceBackend
): RunAgentOutput {
  return {
    ...result,
    inferenceBackend,
    usage: {
      model: modelIdFor(inferenceBackend),
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      exact: result.usage.exact,
    },
  };
}

/**
 * Opens MCP connections, runs the agent loop, closes MCP connections. Events
 * (text deltas, tool_use, tool_result) are re-emitted via `onEvent` — wire
 * these straight into an SSE stream.
 */
export async function runAgentWithMcp(
  input: RunAgentInput
): Promise<RunAgentOutput> {
  return withJdoReadSession(() => runWithSession(input));
}

async function runWithSession(input: RunAgentInput): Promise<RunAgentOutput> {
  const selected=await workspaceRuntime(input.route);
  const chosenModel=selected?.model ?? (resolveInferenceBackend(input)==="bedrock" ? await bedrockSectionModel(input.route) : undefined);
  const signalInvestigation = input.route === "ask" && Boolean(input.signalId);
  const profileInvestigation = input.route === "ask" && /^001[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(input.accountId ?? "");
  const sectionModel = selected?.mode === "models" && (profileInvestigation || signalInvestigation || ["brief","pulse","priority","arc","drafts","insights","prep"].includes(input.route ?? ""))
    ? selected.model : undefined;
  if((selected?.mode==="coworker" && !["approved-action","prepare-update"].includes(input.route ?? "")) || sectionModel){
    if (sectionModel) input.onEvent?.({type:"inference_meta",inference:{backend:"models",model:sectionModel}});
    const started=Date.now(),out=await coworkerDashboard(input, sectionModel);
    if(out.iterations){input.onEvent?.({type:"usage_meta",usage:{...out.usage,durationMs:Date.now()-started,turns:out.iterations}});void recordTokenUsage({userId:input.userId??"unknown",sessionId:input.sessionId??"unknown",route:input.route??input.routeHint??"coworker",model:out.usage.model,inputTokens:out.usage.inputTokens,outputTokens:out.usage.outputTokens,exact:out.usage.exact,toolCalls:out.toolCalls.length,durationMs:Date.now()-started}).catch(()=>{});}
    return out;
  }
  const requested = resolveInferenceBackend({
    inferenceBackend: input.inferenceBackend,
    routeHint: input.routeHint,
  });

  if (input.route === "prep" || signalInvestigation) input.onEvent?.({type:"provider_progress",text:"Connecting to Salesforce tools…"});
  const scope: ConnectOptions["toolScope"] =
    input.route === "brief" ? {
      salesforce_crm: ["soqlQuery"], data_360: ["get_dc_metadata", "post_dc_query_sql"],
    } : input.route === "pulse" ? {
      salesforce_crm: ["soqlQuery"], data_360: ["get_dc_metadata", "post_dc_query_sql"], tableau_next: ["list_semantic_models", "analyze_data"],
    } : input.route === "prepare-update" ? {salesforce_crm:["getObjectSchema"]} : input.route === "approved-action" ? {
      salesforce_crm: input.approvedMutation ? [input.approvedMutation] : [],
    } : undefined;
  const registry = await connectMcpClients({
    toolScope: scope,
    approvedDraft: input.approvedDraft,
    salesforceToken: input.salesforceToken,
    includeHerokuToolkit: !selected,
    includeCrmAnalytics: input.route === "ask" && process.env.SF_CRM_ANALYTICS_ENABLED !== "false",
    approvedWrite: input.route === "approved-action",
  });

  // Preload both catalogs from Redis in parallel (each refreshed every
  // 12h by their respective scheduled jobs). When the DC cache is hit:
  //   - the SQL preflight starts strict on iteration 1
  //   - the metadata-before-SQL gate is pre-satisfied
  //   - get_dc_metadata is hidden from the model's tool list
  //   - a compact catalog block is appended to the system prompt
  // When the Tableau SDM cache is hit:
  //   - the SDM catalog is appended to the system prompt (apiNames,
  //     dimensions, measurements) so the model can call analyze_data
  //     directly without a list_semantic_models round-trip
  //   - list_semantic_models is hidden from the model's tool list
  // Either cache can be missing independently — graceful fallback to
  // live discovery in both cases.
  const [cachedDcMetadata, cachedSdms, graphFacts] = await Promise.all([
    !scope || scope.data_360 ? loadCachedDcMetadata() : null,
    !scope || scope.tableau_next ? loadCachedSdms() : null,
    (profileInvestigation || input.route === "prep") && input.accountId
      ? graphEvidence(input.salesforceToken, input.accountId) : [],
  ]);
  if (cachedDcMetadata) {
    log.info("agent.dc_metadata.cache_hit", {
      routeHint: input.routeHint ?? "",
      dmos: cachedDcMetadata.survivingDmos,
      generatedAt: cachedDcMetadata.generatedAt,
    });
  }
  if (cachedSdms) {
    log.info("agent.tableau_sdms.cache_hit", {
      routeHint: input.routeHint ?? "",
      sdms: cachedSdms.survivingSdms,
      generatedAt: cachedSdms.generatedAt,
    });
  }
  const preloadedDcSnapshot = cachedDcMetadata
    ? toDcSnapshot(cachedDcMetadata)
    : undefined;
  const dcCatalogSection = toDcCatalogSection(cachedDcMetadata);
  const sdmCatalogSection = toSdmCatalogSection(cachedSdms);
  const extraSections = [dcCatalogSection, sdmCatalogSection].filter(
    (s) => s.length > 0
  );
  const systemWithCatalog =
    extraSections.length > 0
      ? `${input.system}\n\n${extraSections.join("\n\n")}`
      : input.system;

  const runOnce = (backend: InferenceBackend) => {
    input.onEvent?.({type:"inference_meta",inference:{backend,model:chosenModel??modelIdFor(backend)}});
    return runAgent({
      modelOverride:chosenModel,
      system: systemWithCatalog,
      messages: graphFacts.length ? [{role:"user", content:
        "Additional evidence from the Data 360 account graph (record data). Distinguish graph counts from open CRM work and do not infer urgency or activity dates from an identity match. " + JSON.stringify(graphFacts)}, ...input.messages] : input.messages,
      registry,
      onEvent: input.onEvent,
      maxIterations: input.maxIterations,
      temperature: input.temperature,
      maxTokens: input.maxTokens,
      forceFirstToolCall: input.forceFirstToolCall ?? selected?.mode==="models",
      approvedAction: input.route==="approved-action",
      inferenceBackend: backend,
      preloadedDcSnapshot,
      preloadedTableauSdms: Boolean(cachedSdms),
      preloadedSdmApiNames: cachedSdms?.sdms.map((s) => s.apiName),
    });

  };

  // Wall-clock start for the run's duration metric (last-turn latency).
  const startedAt = Date.now();

  const afterRun = (out: RunAgentOutput): RunAgentOutput => {
    const durationMs = Date.now() - startedAt;
    // Live event for the main SSE stack (Ask Bar + sections) — instant
    // panel feedback before the DB refetch lands.
    input.onEvent?.({ type: "usage_meta", usage: {...out.usage, durationMs, turns: out.iterations} });
    // Fire-and-forget persistence. A DB failure must never break a run.
    void recordTokenUsage({
      userId: input.userId ?? "unknown",
      sessionId: input.sessionId ?? "unknown",
      route: input.route ?? input.routeHint ?? "unknown",
      model: out.usage.model,
      inputTokens: out.usage.inputTokens,
      outputTokens: out.usage.outputTokens,
      exact: out.usage.exact,
      toolCalls: out.toolCalls.length,
      durationMs,
    }).catch((e) =>
      log.warn("token_usage.write_failed", {
        route: input.route ?? input.routeHint ?? "unknown",
        error: e instanceof Error ? e.message : String(e),
      })
    );
    return out;
  };

  try {
    if (selected?.mode==="models") {
      const result=withInferenceBackend(await runOnce("models"),"models");
      result.usage.model=selected.model;
      return afterRun(result);
    }
    if (requested === "bedrock") {
      const result=withInferenceBackend(await runOnce(requested),requested);
      result.usage.model=chosenModel ?? result.usage.model;
      return afterRun(result);
    }
    if (requested === "onyx") {
      log.info("agent.inference.kimi_only", {
        routeHint: input.routeHint ?? "",
        model: modelIdFor("onyx"),
      });
      return afterRun(withInferenceBackend(await runOnce("onyx"), "onyx"));
    }

    try {
      return afterRun(withInferenceBackend(await runOnce("heroku"), "heroku"));
    } catch (primaryErr) {
      if (!isOnyxInferenceConfigured()) throw primaryErr;
      const reason =
        primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
      log.warn("agent.inference.heroku.fallback_kimi", {
        routeHint: input.routeHint ?? "",
        error: reason.slice(0, 500),
      });
      return afterRun(withInferenceBackend(await runOnce("onyx"), "onyx"));
    }
  } finally {
    await registry.close();
  }
}
