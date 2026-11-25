import { signRuntimeIdentity } from "./runtimeGrant";
import { cookies } from "next/headers";
import { refreshAccessToken, type SfTokenResponse } from "./oauth";
import { optionalEnv } from "@/lib/utils";

const COOKIE_NAME = "hz_sf";
const SID_COOKIE_NAME = "hz_sid";
const COOKIE_MAX_AGE = 60 * 60 * 8; // 8 hours, matches typical SF token lifetime

export interface StoredToken {
  access_token: string;
  refresh_token?: string;
  instance_url: string;
  issued_at: number;
  user_id?: string;
  runtimeProof?: string;
  /**
   * Cached once at OAuth write / refresh via GET on the token response's
   * `id` URL (Salesforce identity). Not refetched on every page render.
   */
  banker_display_name?: string;
  banker_email?: string;
}

async function fetchSalesforceIdentity(
  accessToken: string,
  identityUrl: string
): Promise<{ display_name?: string; email?: string }> {
  try {
    const res = await fetch(identityUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
    if (!res.ok) return {};
    const j = (await res.json()) as Record<string, unknown>;
    const display_name =
      typeof j.display_name === "string"
        ? j.display_name
        : typeof j.name === "string"
          ? j.name
          : undefined;
    const email =
      typeof j.email === "string"
        ? j.email
        : typeof j.username === "string" && j.username.includes("@")
          ? j.username
          : typeof j.preferred_username === "string"
            ? j.preferred_username
            : undefined;
    return { display_name, email };
  } catch {
    return {};
  }
}

/**
 * Writes `hz_sf` after code exchange or refresh. One GET to the
 * Salesforce identity URL (`id` on the token response) populates
 * banker_display_name / banker_email — cached in the httpOnly cookie,
 * not loaded per render.
 */
export async function persistTokenFromOAuthResponse(
  token: SfTokenResponse,
  previous?: StoredToken | null
): Promise<void> {
  const jar = await cookies();
  const identity = await fetchSalesforceIdentity(
    token.access_token,
    token.id
  );
  const payload: StoredToken = {
    access_token: token.access_token,
    refresh_token: token.refresh_token,
    instance_url: token.instance_url,
    issued_at: Number(token.issued_at),
    user_id: token.id.split("/").pop(),
    banker_display_name:
      identity.display_name?.trim() ||
      previous?.banker_display_name?.trim(),
    banker_email: identity.email?.trim() || previous?.banker_email?.trim(),
  };
  payload.runtimeProof = signRuntimeIdentity(payload);
  jar.set(COOKIE_NAME, JSON.stringify(payload), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  });
  // Session id for token-spend accounting. Mint once per login; a refresh
  // (previous != null with an existing hz_sid) keeps the same id so the
  // tally is continuous across the 8h token lifetime.
  if (!jar.get(SID_COOKIE_NAME)?.value) {
    const sid =
      (globalThis as { crypto?: { randomUUID?: () => string } }).crypto?.randomUUID?.() ??
      `sid_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    jar.set(SID_COOKIE_NAME, sid, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: COOKIE_MAX_AGE,
    });
  }
}

export async function getTokenCookie(): Promise<StoredToken | null> {
  const raw = (await cookies()).get(COOKIE_NAME)?.value;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredToken;
  } catch {
    return null;
  }
}

/**
 * Stable id for the current login session, used to scope token-spend
 * accounting. Falls back to a per-user "legacy:" id for sessions that
 * predate the hz_sid cookie so their spend still accumulates.
 */
export async function getSessionId(): Promise<string> {
  const jar = await cookies();
  const sid = jar.get(SID_COOKIE_NAME)?.value;
  if (sid) return sid;
  const raw = jar.get(COOKIE_NAME)?.value;
  if (raw) {
    try {
      const t = JSON.parse(raw) as StoredToken;
      if (t.user_id) return `legacy:${t.user_id}`;
    } catch {
      /* fall through */
    }
  }
  return "legacy:unknown";
}

export async function clearTokenCookie(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE_NAME);
  jar.delete(SID_COOKIE_NAME);
}

/**
 * Display name for agent prompts (morning brief, insights, prep). Prefers
 * Salesforce identity from the session cookie (OAuth `id` URL) over
 * `DEMO_BANKER_NAME` so copy matches the signed-in user, not demo env.
 */
export function resolveBankerDisplayName(token: StoredToken | null): string {
  const envName = optionalEnv("DEMO_BANKER_NAME", "").trim();
  return (
    (token?.banker_display_name && token.banker_display_name.trim()) ||
    envName ||
    "there"
  );
}

/** Server-only: banker row for the signed-in header user menu. */
export async function getBankerMenuProfile(): Promise<{ name: string; email: string }> {
  const t = await getTokenCookie();
  const envEmail = optionalEnv("DEMO_BANKER_EMAIL", "").trim();
  const raw = resolveBankerDisplayName(t);
  const name = raw === "there" ? "Banker" : raw;
  const email =
    (t?.banker_email && t.banker_email.trim()) || envEmail || "\u2014";
  return { name, email };
}

export async function ensureFreshToken(): Promise<StoredToken | null> {
  const current = await getTokenCookie();
  if (!current) return null;
  const ageMs = Date.now() - current.issued_at;
  // Refresh proactively when the token is older than 45 minutes.
  const FORTY_FIVE_MIN = 45 * 60 * 1000;
  if (ageMs < FORTY_FIVE_MIN || !current.refresh_token) return current;
  try {
    const refreshed = await refreshAccessToken(current.refresh_token);
    await persistTokenFromOAuthResponse(refreshed, current);
    return (await getTokenCookie()) ?? current;
  } catch {
    return current;
  }
}
