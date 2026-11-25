import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { generatePkce } from "@/lib/salesforce/oauth";
import { agentCallback, agentContext, agentLoginOrigin, saveLoginState } from "@/lib/salesforce/agentApi";

export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("runtime") === "coworker" ? "coworker" : "models";
  if (!process.env.SF_AGENT_CLIENT_ID || !process.env.SF_AGENT_CLIENT_SECRET || !process.env.REDIS_URL)
    return new Response("Salesforce agent sign-in needs the Agent API client configuration and Redis.", { status: 503 });
  if (process.env.SF_AGENT_GRANT_TYPE === "client_credentials") {
    return NextResponse.redirect(new URL("/api/connect", process.env.SF_REDIRECT_URI));
  }
  const ctx = await agentContext();
  if (!ctx) return new Response("Sign in to Horizon first.", { status: 401 });
  const state = randomUUID();
  const { challenge, verifier } = generatePkce();
  await ctx.redis.set(ctx.prefix + ":login:" + state, JSON.stringify({ mode, verifier }), "EX", 600);
  await saveLoginState(state);
  const url = new URL("/services/oauth2/authorize", agentLoginOrigin());
  url.search = new URLSearchParams({
    client_id: process.env.SF_AGENT_CLIENT_ID, redirect_uri: agentCallback(),
    scope: "api chatbot_api sfap_api", response_type: "code", state,
    code_challenge: challenge, code_challenge_method: "S256",
  }).toString();
  return NextResponse.redirect(url);
}
