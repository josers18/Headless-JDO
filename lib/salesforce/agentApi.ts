import {observeBackend} from "@/lib/serverActivity";
import { randomUUID, createHash } from "node:crypto";
import { cookies } from "next/headers";
import { ensureFreshToken, getSessionId } from "./token";
import { getRedis } from "@/lib/redis";

export const agentApi = "https://api.salesforce.com/einstein/ai-agent/v1";
export async function agentContext() {
  const banker = await ensureFreshToken();
  if (!banker?.user_id) return null;
  const redis = getRedis();
  if (!redis) throw new Error("Configure Redis for Salesforce agent sessions.");
  const key = createHash("sha256").update(JSON.stringify([
    banker.instance_url, banker.user_id, await getSessionId(),
  ])).digest("hex");
  return { banker, redis, prefix: "horizon:agents:" + key };
}

export function agentCallback() {
  return new URL("/api/agent/callback", process.env.SF_REDIRECT_URI).href;
}

export function agentLoginOrigin() {
  return new URL(process.env.SF_AGENT_LOGIN_URL || process.env.SF_LOGIN_URL || "").origin;
}

export async function saveLoginState(value: string) {
  (await cookies()).set("hz_agent_login", value, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    path: "/api/agent", maxAge: 600,
  });
}

export async function agentRequest(token: string, path: string, method: string, body?: unknown, signal?:AbortSignal) {
  return observeBackend("Agent API",method+" "+path.replace(/(sessions|agents)\/[^/]+/g,"$1/:id"),{method},()=>fetch(agentApi + path, {
    method, cache: "no-store", signal: signal ?? AbortSignal.timeout(50000),
    headers: {
      Authorization: "Bearer " + token, "Content-Type": "application/json",
      Accept: path.endsWith("/stream") ? "text/event-stream" : "application/json", ...(method === "DELETE" ? { "x-session-end-reason": "UserRequest" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
}

export function startAgentSession(token: string, id: string, instance: string, signal?:AbortSignal) {
  return agentRequest(token, "/agents/" + encodeURIComponent(id) + "/sessions", "POST", {
    externalSessionKey: randomUUID(), instanceConfig: { endpoint: instance }, bypassUser: false,
    streamingCapabilities: { chunkTypes: ["Text","LightningChunk"] },
  },signal);
}
