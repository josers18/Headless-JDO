const providers: Record<string, string> = {
  amazon: "Amazon", anthropic: "Anthropic", mistral: "Mistral AI", nvidia: "NVIDIA",
  openai: "OpenAI", xai: "xAI",
};

export function bedrockProvider(model: string) {
  const family = model.replace(/^(?:us|eu|apac|global)\./, "").split(".")[0];
  return providers[family ?? ""];
}
