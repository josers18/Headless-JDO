import OpenAI from "openai";
import { requireEnv } from "@/lib/utils";

export function usesBedrock(): boolean {
  return process.env.INFERENCE_PROVIDER === "bedrock";
}

export function bedrockModel(): string {
  return process.env.BEDROCK_MODEL_ID || "us.openai.gpt-5.6-terra";
}

let client: OpenAI | undefined;

export function bedrockClient(): OpenAI {
  const apiKey = requireEnv("BEDROCK_API_KEY");
  const base = (process.env.BEDROCK_BASE_URL || "https://bedrock-runtime.us-east-1.amazonaws.com/openai").replace(/\/+$/, "");
  return client ??= new OpenAI({ apiKey, baseURL: base.endsWith("/v1") ? base : base + "/v1" });
}

/** VDP's Bedrock GPT-5 Chat Completions request rules. */
export function samplingParams(model: string, withTools: boolean, maxTokens?: number, temperature?: number) {
  if (usesBedrock() && /gpt-5/i.test(model)) {
    return {
      max_completion_tokens: maxTokens,
      reasoning_effort: withTools ? "none" as const : "medium" as const,
    };
  }
  return { max_tokens: maxTokens, temperature };
}
