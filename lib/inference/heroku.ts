import { streamModel } from "@/lib/inference/bedrockConverse";
import type {AgentProgress} from "@/lib/salesforce/agentStream";
import { inferenceEndpoint } from "@/lib/sse/stream";
import { observeBackend } from "@/lib/serverActivity";
/**
 * Isolated Heroku Managed Inference client for the v1.1 expansion.
 *
 * Used ONLY by Ask My Data (`/ask`) and Analyze (`/analyze`). The Today
 * surface (`/`) continues to use `lib/llm/heroku.ts` + `lib/llm/provider.ts`
 * — this file deliberately shares nothing with that path so cost routing
 * (cheap Kimi / MiniMax here, hero Claude on Today) stays clean.
 *
 * Two tiers:
 *   - "reasoning" → Kimi K2 Thinking via HEROKU_INFERENCE_ONYX_*
 *                    (primary agent turns, multi-step tool use)
 *   - "short"     → MiniMax M2 via HEROKU_INFERENCE_IVORY_*
 *                    (thread titles, follow-ups, chart selection, etc.)
 *
 * Both models speak the OpenAI-compatible /v1/chat/completions wrapper.
 *
 * Streaming output is normalized to a simple event shape so consumers
 * don't have to know the underlying SDK. See {@link HerokuInferenceEvent}.
 */

import { bedrockSectionModel,workspaceRuntime,workspaceConnection,searchAnswer } from "@/lib/salesforce/workspaceRuntime";
import { salesforceModelClient } from "./salesforceClient";
import { bedrockClient, bedrockModel, samplingParams, usesBedrock } from "./bedrock";
import OpenAI from "openai";
import type {
  ChatCompletionMessageParam,
  ChatCompletionTool,
  ChatCompletionToolChoiceOption,
} from "openai/resources/chat/completions";
import { estimateTokens, foldUsageChunk } from "@/lib/llm/tokenUsageCapture";

export type HerokuInferenceTier = "reasoning" | "short";

/** Normalized streaming event shape (Q-T0-3-b option A). */
export type HerokuInferenceEvent =
  | { type: "token"; text: string }
  | {
      type: "tool_call";
      // Streaming tool_call deltas: `id` and `name` may appear across
      // chunks, `input` is accumulated partial-JSON until `done` is seen
      // for that call index.
      index: number;
      id?: string;
      name?: string;
      inputDelta?: string;
    }
  | {
      type: "tool_call_complete";
      index: number;
      id: string;
      name: string;
      input: unknown;
    }
  | { type: "done"; stopReason: string | null }
  | {
      type: "usage";
      model: string;
      inputTokens: number;
      outputTokens: number;
      exact: boolean;
    };

export type HerokuInferenceParams = {
  onProgress?:(event:AgentProgress)=>void;
  surface?: string;
  tier: HerokuInferenceTier;
  system?: string;
  messages: ChatCompletionMessageParam[];
  tools?: ChatCompletionTool[];
  toolChoice?: ChatCompletionToolChoiceOption;
  /**
   * When set, the underlying request asks for JSON mode. Keep the prompt
   * disciplined — OpenAI-compatible JSON mode still expects the model to
   * be told it must return JSON.
   */
  responseFormat?: { type: "json_object" };
  temperature?: number;
  maxTokens?: number;
  /** Aborts the underlying fetch. */
  signal?: AbortSignal;
};

export type HerokuInferenceResult = {
  text: string;
  toolCalls: Array<{ id: string; name: string; input: unknown }>;
  stopReason: string | null;
  tier: HerokuInferenceTier;
  modelId: string;
};

// ─── Client factories ─────────────────────────────────────────────────────

const _clients: Partial<Record<HerokuInferenceTier, OpenAI>> = {};

function clientFor(tier: HerokuInferenceTier): {
  client: OpenAI;
  modelId: string;
} {
  if (usesBedrock()) return { client: bedrockClient(), modelId: bedrockModel() };
  const cfg = resolveTierConfig(tier);
  if (!_clients[tier]) {
    const base = cfg.url.replace(/\/$/, "");
    _clients[tier] = new OpenAI({
      apiKey: cfg.key,
      baseURL: `${base}/v1`,
    });
  }
  return { client: _clients[tier]!, modelId: cfg.modelId };
}

function resolveTierConfig(tier: HerokuInferenceTier): {
  url: string;
  key: string;
  modelId: string;
} {
  if (tier === "reasoning") {
    return {
      url: mustEnv("HEROKU_INFERENCE_ONYX_URL"),
      key: mustEnv("HEROKU_INFERENCE_ONYX_KEY"),
      modelId: mustEnv("HEROKU_INFERENCE_ONYX_MODEL_ID"),
    };
  }
  return {
    url: mustEnv("HEROKU_INFERENCE_IVORY_URL"),
    key: mustEnv("HEROKU_INFERENCE_IVORY_KEY"),
    modelId: mustEnv("HEROKU_INFERENCE_IVORY_MODEL_ID"),
  };
}

function mustEnv(name: string): string {
  const v = process.env[name];
  if (!v || !v.trim()) {
    throw new Error(
      `${name} is not set. Add it to .env (see .env.example). ` +
        `v1.1-expansion (T0-3) requires Kimi (ONYX) + MiniMax (IVORY) envs.`
    );
  }
  return v.trim();
}

/** True when the tier's required env vars are populated. */
export function isTierConfigured(tier: HerokuInferenceTier): boolean {
  if (usesBedrock()) return Boolean(process.env.BEDROCK_API_KEY?.trim());
  try {
    resolveTierConfig(tier);
    return true;
  } catch {
    return false;
  }
}

// ─── Public API ───────────────────────────────────────────────────────────

/**
 * One-shot completion. Internally uses streaming to get token-level
 * deltas and tool-call assembly, but buffers everything into a single
 * result. Prefer {@link streamHeroku} when the caller needs to forward
 * tokens to the UI as they arrive.
 */
export async function inferHeroku(
  params: HerokuInferenceParams
): Promise<HerokuInferenceResult> {
  const selected=await workspaceRuntime(params.surface);
  const modelId=selected?.model??(usesBedrock()?await bedrockSectionModel(params.surface):clientFor(params.tier).modelId);
  const backend=selected?.mode??(usesBedrock()?"bedrock":"heroku");
  const fields:Record<string,unknown>={model:modelId,backend,endpoint:selected || usesBedrock() ? inferenceEndpoint(backend,modelId) : undefined};
  return observeBackend("Background inference",params.surface??"Model completion",fields,async()=>{
    let text = "";
    const tools = new Map<
      number,
      { id: string; name: string; argsJson: string }
    >();
    let stopReason: string | null = null;

    for await (const ev of streamHeroku(params)) {
      if (ev.type === "token") {
        text += ev.text;
      } else if (ev.type === "tool_call") {
        const prev = tools.get(ev.index) ?? { id: "", name: "", argsJson: "" };
        if (ev.id) prev.id = ev.id;
        if (ev.name) prev.name = ev.name;
        if (ev.inputDelta) prev.argsJson += ev.inputDelta;
        tools.set(ev.index, prev);
      } else if (ev.type === "tool_call_complete") {
        tools.set(ev.index, {
          id: ev.id,
          name: ev.name,
          argsJson: JSON.stringify(ev.input ?? {}),
        });
      } else if (ev.type === "usage") {
        fields.usage={inputTokens:ev.inputTokens,outputTokens:ev.outputTokens,exact:ev.exact,turns:1};
      } else if (ev.type === "done") {
        stopReason = ev.stopReason;
      }
    }

    const toolCalls = [...tools.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, v]) => v)
      .filter((v) => v.name)
      .map((v) => ({
        id: v.id,
        name: v.name,
        input: safeParseJson(v.argsJson),
      }));

    return {
      text,
      toolCalls,
      stopReason,
      tier: params.tier,
      modelId,
    };
  });
}

/**
 * Streaming variant. Yields normalized events as they arrive from the
 * upstream SDK. Callers typically forward `token` events straight to an
 * SSE stream and accumulate `tool_call` deltas for dispatch.
 */
export async function* streamHeroku(
  params: HerokuInferenceParams
): AsyncGenerator<HerokuInferenceEvent, void, unknown> {
  const selected=await workspaceRuntime(params.surface);
  if(selected?.mode==="coworker"){
    const {bearer,instance}=await workspaceConnection();
    const history=params.messages.filter(m=>m.role==="user"||m.role==="assistant").slice(-8);
    const lastTool=params.messages.filter(m=>m.role==="tool").at(-1);
    const q=history.map(m=>m.role+": "+(typeof m.content==="string"?m.content:JSON.stringify(m.content))).join("\n")+(lastTool?"\nTableau returned this data for the question: "+String(lastTool.content).slice(0,4500):"");
    const text=await searchAnswer(bearer,instance,q,params.onProgress);
    yield {type:"token",text};
    yield {type:"usage",model:selected.model,inputTokens:estimateTokens(q),outputTokens:estimateTokens(text),exact:false};
    yield {type:"done",stopReason:"stop"};return;
  }
  const { client, modelId } = selected?{client:salesforceModelClient(selected.model,params.surface),modelId:selected.model}:usesBedrock()?{client:bedrockClient(),modelId:await bedrockSectionModel(params.surface)}:clientFor(params.tier);

  const messages: ChatCompletionMessageParam[] = params.system
    ? [{ role: "system", content: params.system }, ...params.messages]
    : params.messages;

  if(selected?.mode === "models") params.onProgress?.({type:"progress",text:"Generating with "+modelId+"…"});
  const stream = await streamModel(client,
    {
      model: modelId,
      messages,
      stream: true,
      stream_options: { include_usage: true },
      ...(params.tools && params.tools.length > 0
        ? { tools: params.tools, tool_choice: params.toolChoice ?? "auto" }
        : {}),
      ...(params.responseFormat
        ? { response_format: params.responseFormat }
        : {}),
      ...samplingParams(modelId, Boolean(params.tools?.length), params.maxTokens, params.temperature),
    },
    params.signal
  );

  // Track in-flight tool calls so we can emit `tool_call_complete` once
  // the upstream finish_reason confirms the model is done emitting.
  const inflight = new Map<
    number,
    { id: string; name: string; argsJson: string }
  >();
  let stopReason: string | null = null;

  const usageAcc = { inputTokens: 0, outputTokens: 0, exact: false };
  let assistantText = "";

  for await (const chunk of stream) {
    foldUsageChunk(usageAcc, chunk.usage);
    const choice = chunk.choices[0];
    if (!choice) continue;
    const delta = choice.delta;

    if (
      delta &&
      typeof delta.content === "string" &&
      delta.content.length > 0
    ) {
      assistantText += delta.content;
      yield { type: "token", text: delta.content };
    }

    if (delta?.tool_calls) {
      for (const tc of delta.tool_calls) {
        const idx = tc.index ?? 0;
        const prev = inflight.get(idx) ?? { id: "", name: "", argsJson: "" };
        if (tc.id) prev.id = tc.id;
        if (tc.function?.name) prev.name = tc.function.name;
        if (tc.function?.arguments) prev.argsJson += tc.function.arguments;
        inflight.set(idx, prev);
        yield {
          type: "tool_call",
          index: idx,
          id: tc.id ?? undefined,
          name: tc.function?.name ?? undefined,
          inputDelta: tc.function?.arguments ?? undefined,
        };
      }
    }

    if (choice.finish_reason) {
      stopReason = choice.finish_reason;
    }
  }

  // On finish, emit a completion marker for each buffered tool call
  // so callers don't have to reassemble partial JSON themselves.
  for (const [idx, v] of [...inflight.entries()].sort(([a], [b]) => a - b)) {
    if (!v.name) continue;
    yield {
      type: "tool_call_complete",
      index: idx,
      id: v.id,
      name: v.name,
      input: safeParseJson(v.argsJson),
    };
  }

  // why: stamp the usage event with the tier's RESOLVED model id (from
  // clientFor) rather than letting callers guess — otherwise a tier served
  // by a non-Kimi backend would be mislabeled in the token-spend panel.
  yield usageAcc.exact
    ? {
        type: "usage" as const,
        model: modelId,
        inputTokens: usageAcc.inputTokens,
        outputTokens: usageAcc.outputTokens,
        exact: true,
      }
    : {
        type: "usage" as const,
        model: modelId,
        inputTokens: estimateTokens(
          messages
            .map((m) =>
              typeof m.content === "string"
                ? m.content
                : JSON.stringify(m.content ?? "")
            )
            .join("\n")
        ),
        outputTokens: estimateTokens(assistantText),
        exact: false,
      };

  yield { type: "done", stopReason };
}

function safeParseJson(s: string): unknown {
  if (!s.trim()) return {};
  try {
    return JSON.parse(s);
  } catch {
    return { _raw: s };
  }
}
