import { converseModels } from "./bedrockConverse";
import OpenAI from "openai";
import { requireEnv } from "@/lib/utils";

export function usesBedrock(): boolean {
  return process.env.INFERENCE_PROVIDER === "bedrock";
}

export function bedrockModel(): string {
  return process.env.BEDROCK_MODEL_ID || "us.openai.gpt-5.6-terra";
}

export function bedrockModels() {
  const configured = process.env.BEDROCK_MODEL_IDS?.split(",").map(id=>id.trim()).filter(Boolean);
  return [...new Set([bedrockModel(),...(configured ?? ["openai.gpt-oss-120b-1:0","openai.gpt-oss-20b-1:0",
    "us.openai.gpt-5.6-luna","us.openai.gpt-5.6-sol","us.openai.gpt-6-luna","us.openai.gpt-6-sol",
    "mistral.mistral-large-3-675b-instruct","mistral.ministral-3-8b-instruct","mistral.ministral-3-14b-instruct","mistral.devstral-2-123b",
    "nvidia.nemotron-nano-3-30b","nvidia.nemotron-super-3-120b","us.xai.grok-4.6","us.xai.grok-4.7", ...converseModels])])];
}

let client: OpenAI | undefined;

export function bedrockBaseURL(): string {
  const base = (process.env.BEDROCK_BASE_URL || "https://bedrock-runtime.us-east-1.amazonaws.com/openai").replace(/\/+$/, "");
  return base.endsWith("/v1") ? base : base + "/v1";
}

export function bedrockClient(): OpenAI {
  return client ??= new OpenAI({ apiKey: requireEnv("BEDROCK_API_KEY"), baseURL: bedrockBaseURL() });
}

/** VDP's Bedrock GPT-5 Chat Completions request rules. */
export function samplingParams(model: string, withTools: boolean, maxTokens?: number, temperature?: number) {
  if (usesBedrock() && /gpt-[56]/i.test(model)) {
    return {
      max_completion_tokens: maxTokens,
      reasoning_effort: withTools ? "none" as const : "medium" as const,
    };
  }
  return { max_tokens: maxTokens, temperature };
}
