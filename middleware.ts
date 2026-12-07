import { usageSurface } from "./lib/mcp/usageSurface";
import { telemetryRuntime } from "./lib/telemetryRuntime";
import { NextRequest, NextResponse } from "next/server";

// Preserve bookmarked runtime links from the initial rollout.
export function middleware(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith("/api/")) {
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-horizon-surface", usageSurface(req.nextUrl.pathname));
    const path=req.nextUrl.pathname;
    const detailRoutes=["/api/sf/entity-by-names","/api/sf/labels","/api/telemetry/usage"];
    requestHeaders.set("x-horizon-caller",detailRoutes.includes(path)?path:usageSurface(path));
    return NextResponse.next({ request: { headers: requestHeaders } });
  }
  const mode = req.nextUrl.searchParams.get("runtime");
  if (!mode || !["horizon", "coworker", "models"].includes(mode))
    return NextResponse.next();
  const target = new URL(process.env.APP_URL || req.nextUrl.origin);
  target.pathname = req.nextUrl.pathname;
  target.search = req.nextUrl.search;
  target.searchParams.delete("runtime");
  const response = NextResponse.redirect(target);
  const model = req.cookies.get("hz-model")?.value;
  if (telemetryRuntime(req.cookies.get("hz-runtime")?.value, model) !== telemetryRuntime(mode, model || "sfdc_ai__DefaultGPT41"))
    response.cookies.set("hz-telemetry-run", crypto.randomUUID(), {
      path: "/", sameSite: "lax", secure: target.protocol === "https:", maxAge: 2592000,
    });
  response.cookies.set("hz-runtime", mode, {
    path: "/",
    sameSite: "lax",
    secure: target.protocol === "https:",
    maxAge: 2592000,
  });
  if (mode === "models" && !req.cookies.get("hz-model")?.value)
    response.cookies.set("hz-model", "sfdc_ai__DefaultGPT41", {
      path: "/",
      sameSite: "lax",
      secure: target.protocol === "https:",
      maxAge: 2592000,
    });
  return response;
}
export const config = { matcher: ["/", "/api/:path*"] };
