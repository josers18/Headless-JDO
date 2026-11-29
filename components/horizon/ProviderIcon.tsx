import { Cpu } from "lucide-react";

const brands = [
  ["OpenAI", "openai", /openai|gpt|^o\d/i],
  ["Anthropic", "anthropic", /anthropic|claude/i],
  ["Google", "google", /gemini|gemma|vertex|google/i],
  ["Amazon", "amazon", /amazon|nova|titan/i],
  ["Mistral AI", "mistral", /mistral|ministral|devstral|magistral/i],
  ["NVIDIA", "nvidia", /nvidia|nemotron/i],
  ["xAI", "xai", /xai|grok/i],
  ["Meta", "meta", /llama|meta\./i],
  ["Cohere", "cohere", /cohere|command-r/i],
  ["DeepSeek", "deepseek", /deepseek/i],
  ["Qwen", "qwen", /qwen/i],
  ["Salesforce", "salesforce", /salesforce|einstein|sfdc|search agent/i],
] as const;

export function ProviderIcon({model,size=12}:{model:string;size?:number}) {
  const brand=brands.find(([, , pattern])=>pattern.test(model));
  if (!brand) return <Cpu size={size} aria-label="Provider unreported" />;
  const [name,asset]=brand, url="/providers/"+asset+".svg";
  if (asset==="openai" || asset==="xai") return <span role="img" aria-label={name} title={name}
    style={{display:"inline-block",flex:"none",width:size,height:size,backgroundColor:"var(--ink, CanvasText)",
      mask:`url(${url}) center / contain no-repeat`,WebkitMask:`url(${url}) center / contain no-repeat`}}/>;
  return <img src={url} alt={name} title={name} width={size} height={size} style={{width:size,height:size,flex:"none"}}/>;
}
