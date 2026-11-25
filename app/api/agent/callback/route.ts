import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { agentCallback, agentContext, agentLoginOrigin } from "@/lib/salesforce/agentApi";

export async function GET(req: NextRequest) {
  const ctx = await agentContext();
  const state = req.nextUrl.searchParams.get("state");
  const jar = await cookies();
  if (!ctx || !state || state !== jar.get("hz_agent_login")?.value)
    return new Response("Agent sign-in expired. Start again from Horizon.", { status: 400 });
  const saved = await ctx.redis.getdel(ctx.prefix + ":login:" + state);
  if (!saved) return new Response("Agent sign-in expired.", { status: 400 });
  const { mode, verifier } = JSON.parse(saved);
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return new Response("Agent sign-in was not completed.", { status: 400 });
  const res = await fetch(agentLoginOrigin() + "/services/oauth2/token", {
    method: "POST", cache: "no-store",
    body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier,
      client_id: process.env.SF_AGENT_CLIENT_ID!, client_secret: process.env.SF_AGENT_CLIENT_SECRET!,
      redirect_uri: agentCallback(),
    }),
  });
  if (!res.ok) return new Response("Salesforce declined the Agent API token exchange.", { status: 401 });
  const auth = await res.json();
  if (!auth.access_token || auth.id?.split("/").pop() !== ctx.banker.user_id ||
      new URL(auth.instance_url).origin !== new URL(ctx.banker.instance_url).origin)
    return new Response("Connect with the same Salesforce org and banker as Horizon.", { status: 403 });
  await ctx.redis.set(ctx.prefix + ":token", JSON.stringify({ bearer: auth.access_token, instance: new URL(auth.instance_url).origin }), "EX", 1800);
  const redirect = new URL("/", agentCallback());
  redirect.searchParams.set("runtime", mode);
  return NextResponse.redirect(redirect);
}
