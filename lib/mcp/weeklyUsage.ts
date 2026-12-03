import { normalizeUsageSurface } from "./usageSurface";
import { getRedis } from "../redis";

export type UsageEvent = {
  id: string;
  surface: string;
  kind: "dispatch" | "section_replay" | "reported_model_turn";
  server?: string;
  tool?: string;
  outcome?: "ok" | "error";
  durationMs?: number;
};

const DAY = 86_400_000;
const usageKey = (time: number) => "horizon:mcp-usage:v1:" + new Date(time).toISOString().slice(0, 10);

export async function recordUsage(event: UsageEvent) {
  const redis = getRedis();
  if (!redis) return;
  const now = Date.now();
  const key = usageKey(now);
  // One member per physical completion. Only operational dimensions are serialized.
  const {id, kind, server, tool, durationMs, outcome} = event;
  const member = JSON.stringify({id, kind, server, tool, durationMs, outcome, surface:normalizeUsageSurface(event.surface)});
  await redis.multi().zadd(key, now, member).expire(key, 8 * DAY / 1000).exec();
}

export function summarizeUsage(events: UsageEvent[]) {
  const groups = new Map<string, {surface: string; kind: string; server?: string; tool?: string; count: number; errors: number; durations: number[]}>();
  for (const event of events) {
    const { surface, kind, server, tool } = event;
    const key = JSON.stringify([surface, kind, server, tool]);
    const group = groups.get(key) ?? {surface, kind, server, tool, count: 0, errors: 0, durations: []};
    group.count++;
    if (event.outcome === "error") group.errors++;
    if (event.durationMs !== undefined) group.durations.push(event.durationMs);
    groups.set(key, group);
  }
  return [...groups.values()].map(({durations, ...group}) => {
    durations.sort((a,b) => a-b);
    return {...group, errorRate: group.kind === "dispatch" ? group.errors/group.count : null,
      p95Ms: durations[Math.ceil(durations.length * 0.95)-1] ?? null};
  }).sort((a,b) => a.surface.localeCompare(b.surface) || b.count-a.count);
}

export async function readWeeklyUsage(now = Date.now()) {
  const redis = getRedis();
  if (!redis) throw new Error("Set REDIS_URL to read MCP usage.");
  const start = now - 7 * DAY;
  const keys = new Set(Array.from({length:8}, (_, index) => usageKey(start + index*DAY)));
  const events: UsageEvent[] = [];
  for (const key of keys) {
    const rows = await redis.zrangebyscore(key, start, now);
    for (const row of rows) events.push(JSON.parse(row) as UsageEvent);
  }
  return {from: new Date(start).toISOString(), through: new Date(now).toISOString(), rows: summarizeUsage(events)};
}
