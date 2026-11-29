import {
  BedrockRuntimeClient, ConverseStreamCommand, type ContentBlock, type Message,
  type SystemContentBlock, type ToolConfiguration,
} from "@aws-sdk/client-bedrock-runtime";
import type OpenAI from "openai";
import type { ChatCompletionCreateParamsStreaming, ChatCompletionChunk } from "openai/resources/chat/completions";
import { requireEnv } from "@/lib/utils";

export const converseModels = [
  "us.anthropic.claude-haiku-4-5-20251001-v1:0", "us.anthropic.claude-sonnet-5",
  "us.amazon.nova-micro-v1:0", "us.amazon.nova-lite-v1:0", "us.amazon.nova-pro-v1:0",
  "us.amazon.nova-2-lite-v1:0",
];

function converseEndpoint() {
  const url = new URL(process.env.BEDROCK_BASE_URL || "https://bedrock-runtime.us-east-1.amazonaws.com");
  const region = /^bedrock-runtime[.]([a-z0-9-]+)[.]amazonaws[.]com$/.exec(url.hostname)?.[1];
  if (!region) throw Error("Converse requires a regional Amazon Bedrock Runtime endpoint.");
  return { origin: url.origin, region };
}

export function converseUrl(model: string) {
  return converseEndpoint().origin + "/model/" + encodeURIComponent(model) + "/converse-stream";
}

let runtime: BedrockRuntimeClient | undefined;

export async function streamModel(client: OpenAI, params: ChatCompletionCreateParamsStreaming, signal?: AbortSignal): Promise<AsyncIterable<ChatCompletionChunk>> {
  if (!converseModels.includes(params.model))
    return client.chat.completions.create(params, { signal });

  const { origin, region } = converseEndpoint();
  runtime ??= new BedrockRuntimeClient({ region, endpoint: origin, token: { token: requireEnv("BEDROCK_API_KEY") },
    authSchemePreference: ["httpBearerAuth"], maxAttempts: 1 });
  const system: SystemContentBlock[] = [];
  const messages: Message[] = [];
  function append(role: "user" | "assistant", content: ContentBlock[]) {
    const last = messages.at(-1);
    if (last?.role === role) last.content!.push(...content);
    else messages.push({ role, content });
  }
  const choice = params.tool_choice;
  const useTools = Boolean(params.tools?.length) && choice !== "none";
  for (const msg of params.messages) {
    const text = typeof msg.content === "string" ? msg.content : Array.isArray(msg.content)
      ? msg.content.map(part => { if (part.type === "text") return part.text; throw Error("Unsupported Converse content type."); }).join("\n") : "";
    if (msg.role === "system" || msg.role === "developer") { if (text) system.push({ text }); continue; }
    if (msg.role === "tool") {
      append("user", useTools ? [{ toolResult: { toolUseId: msg.tool_call_id, content: [{ text: text || "(empty result)" }] } }]
        : [{text: "Tool result (" + msg.tool_call_id + "): " + text}]);
      continue;
    }
    const blocks: ContentBlock[] = text.trim() ? [{text}] : [];
    if (msg.role === "assistant") {
      for (const call of msg.tool_calls ?? []) {
        if (call.type !== "function") throw Error("Unsupported Converse tool type.");
        blocks.push(useTools ? { toolUse: { toolUseId: call.id, name:call.function.name, input:JSON.parse(call.function.arguments || "{}") } }
          : {text:"Previous tool request: " + call.function.name + " " + call.function.arguments});
      }
    }
    if (blocks.length) append(msg.role === "assistant" ? "assistant" : "user", blocks);
  }
  if (params.response_format?.type === "json_object") system.push({text:"Return a single valid JSON object without Markdown fences."});
  const toolConfig: ToolConfiguration | undefined = !useTools ? undefined : {
    tools: params.tools!.map(tool => {
      if (tool.type !== "function") throw Error("Unsupported Converse function.");
      return {toolSpec:{name:tool.function.name,description:tool.function.description,
        inputSchema:{json:JSON.parse(JSON.stringify(tool.function.parameters ?? {type:"object",properties:{}}))}}};
    }),
    toolChoice: choice === "required" ? {any:{}} : typeof choice === "object" && "function" in choice ? {tool:{name:choice.function.name}} : {auto:{}},
  };
  const result = await runtime.send(new ConverseStreamCommand({ modelId:params.model, messages, system, toolConfig,
    inferenceConfig:{ maxTokens: params.max_tokens ?? params.max_completion_tokens ?? undefined, temperature:params.model === "us.anthropic.claude-sonnet-5" ? undefined : params.temperature ?? undefined } }), {abortSignal:signal});
  if (!result.stream) throw Error("Bedrock returned no event stream.");
  const events = result.stream;
  const id = result.$metadata.requestId ?? crypto.randomUUID(), created = Math.floor(Date.now()/1000);
  return (async function* () {
    for await (const ev of events) {
      const chunk: ChatCompletionChunk = {id,created,model:params.model,object:"chat.completion.chunk",choices:[]};
      const delta: ChatCompletionChunk.Choice.Delta = {};
      let finish: ChatCompletionChunk.Choice["finish_reason"] = null;
      if (ev.contentBlockStart?.start?.toolUse) {
        const tool=ev.contentBlockStart.start.toolUse;
        delta.tool_calls=[{index:ev.contentBlockStart.contentBlockIndex!,id:tool.toolUseId,type:"function",function:{name:tool.name,arguments:""}}];
      } else if (ev.contentBlockDelta?.delta?.toolUse?.input !== undefined) {
        delta.tool_calls=[{index:ev.contentBlockDelta.contentBlockIndex!,function:{arguments:ev.contentBlockDelta.delta.toolUse.input}}];
      } else if (ev.contentBlockDelta?.delta?.text !== undefined) delta.content=ev.contentBlockDelta.delta.text;
      else if (ev.messageStop) finish=ev.messageStop.stopReason==="tool_use"?"tool_calls":ev.messageStop.stopReason==="max_tokens"?"length":"stop";
      else if (ev.metadata?.usage) {
        const usage=ev.metadata.usage;
        chunk.usage={prompt_tokens:usage.inputTokens!,completion_tokens:usage.outputTokens!,total_tokens:usage.totalTokens!};
        yield chunk; continue;
      } else {
        const failure=Object.keys(ev).find(key=>key.endsWith("Exception"));
        if (failure) throw Error("Bedrock Converse stream failed: " + failure);
        continue;
      }
      chunk.choices.push({index:0,delta,finish_reason:finish});
      yield chunk;
    }
  })();
}
