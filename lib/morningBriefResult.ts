import { tryParseJson } from "./client/jsonStream";
import type { MorningBrief } from "@/types/horizon";

export function parseMorningBrief(text:string):MorningBrief|null {
  const brief = tryParseJson<MorningBrief>(text);
  if (!brief || !Array.isArray(brief.items) || !brief.items.every(item =>
    item && typeof item.headline === "string" && item.headline.trim() &&
    typeof item.why === "string" && typeof item.suggested_action === "string" &&
    Array.isArray(item.sources) && item.sources.every(source=>typeof source==="string")
  )) return null;
  return brief;
}
