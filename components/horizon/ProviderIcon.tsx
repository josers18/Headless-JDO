import { Cpu } from "lucide-react";

// Match model families before considering a provider-only identifier. Gateway
// and deployment prefixes can contain Amazon, Bedrock, Salesforce or Vertex.
const families = [
  ["OpenAI", "openai", /openai|gpt|(?:^|[^a-z])o[134](?:[^0-9]|$)/i],
  ["Claude", "anthropic", /claude|anthropic/i],
  ["Gemini", "gemini", /gemini/i],
  ["Gemma", "gemma", /gemma/i],
  ["Mistral", "mistral", /mistral|ministral|devstral|magistral|mixtral|codestral/i],
  ["NVIDIA", "nvidia", /nvidia|nemotron/i],
  ["Grok", "grok", /grok|xai/i],
  ["Meta", "meta", /llama|meta\./i],
  ["Cohere", "cohere", /cohere|command-r/i],
  ["DeepSeek", "deepseek", /deepseek/i],
  ["Qwen", "qwen", /qwen/i],
  ["Amazon Nova", "nova", /nova/i],
  ["Google", "google", /^google$/i],
  ["Salesforce Einstein", "salesforce", /einstein/i],
] as const;

export function runModelNames(fallback?:string, measured?:{model:string}[], turns?:{model?:string}[]) {
  const reported=measured?.map(m=>m.model).filter(Boolean);
  const inferred=turns?.flatMap(t=>t.model?[t.model]:[]);
  return [...new Set(reported?.length ? reported : inferred?.length ? inferred : fallback ? [fallback] : [])];
}

export function ProviderIcon({model,size=12}:{model:string;size?:number}) {
  const family=families.find(([, , pattern])=>pattern.test(model));
  if (!family) return <Cpu size={size} aria-label="Model family unreported" />;
  const [name,asset]=family;
  const mono=["openai","salesforce"].includes(asset) ? asset : asset+"-mono";
  return <span className="model-mark" role="img" aria-label={name} title={name} style={{width:size,height:size}}>
    <img className="model-mark-color" src={"/providers/"+asset+".svg"} alt="" />
    <img className="model-mark-white" src={"/providers/"+mono+".svg"} alt="" />
  </span>;
}
