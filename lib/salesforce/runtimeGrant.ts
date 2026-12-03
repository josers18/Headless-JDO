import { createHmac, timingSafeEqual } from "node:crypto";

type BankerIdentity = { issued_at: number; access_token: string; instance_url: string; user_id?: string; runtimeProof?: string };

export function signRuntimeIdentity(banker: BankerIdentity) {
  const secret = process.env.SF_CLIENT_SECRET;
  if (!secret || !banker.user_id) return undefined;
  return createHmac("sha256", secret).update(JSON.stringify([
    "horizon-runtime-identity-v1", banker.instance_url, banker.user_id, banker.access_token, banker.issued_at,
  ])).digest("hex");
}

export class RuntimeAccessError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

let cached: { bearer: string; instance: string; user: string; expires: number } | undefined;

export function hasSignedRuntimeIdentity(banker: BankerIdentity): boolean {
  const proof = signRuntimeIdentity(banker);
  const age = Date.now() - banker.issued_at;
  return Number.isFinite(age) && age >= -60000 && age <= 8 * 60 * 60 * 1000 && !!proof &&
    typeof banker.runtimeProof === "string" && /^[a-f0-9]{64}$/.test(banker.runtimeProof) &&
    timingSafeEqual(Buffer.from(proof), Buffer.from(banker.runtimeProof));
}

export async function runtimeGrant(banker: BankerIdentity) {
  const instance = process.env.SF_AGENT_LOGIN_URL;
  if (!instance || instance !== banker.instance_url) throw new RuntimeAccessError(403, "This Salesforce connection is configured for a different org.");
  if (!hasSignedRuntimeIdentity(banker)) {
    throw new RuntimeAccessError(401, "Sign in to Horizon again to activate this Salesforce connection.");
  }
  if (!cached || cached.expires <= Date.now() || cached.instance !== instance) {
    const response = await fetch(new URL("/services/oauth2/token", instance), {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({ grant_type: "client_credentials",
        client_id: process.env.SF_AGENT_CLIENT_ID!, client_secret: process.env.SF_AGENT_CLIENT_SECRET! }),
    });
    if (!response.ok) throw new RuntimeAccessError(502, "Salesforce declined the AFD360 app connection.");
    const token = await response.json();
    const user = typeof token.id === "string" && new URL(token.id).pathname.split("/").pop();
    if (!user || token.instance_url !== instance || typeof token.access_token !== "string" || !token.access_token) {
      throw new RuntimeAccessError(502, "Salesforce returned an incomplete app identity.");
    }
    cached = { instance, bearer: token.access_token, user, expires: Date.now() + 60000 };
  }
  if (cached.user !== banker.user_id) throw new RuntimeAccessError(403, "Use the Salesforce login configured as the AFD360 app’s run-as user.");
  return { bearer: cached.bearer, instance };
}
