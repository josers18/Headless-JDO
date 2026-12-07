import { usageSurface } from "./lib/mcp/usageSurface";
import { telemetryRuntime } from "./lib/telemetryRuntime";
import { NextRequest, NextResponse } from "next/server";

// Preserve bookmarked runtime links from the initial rollout.
export function middleware(req: NextRequest) {
  const path=req.nextUrl.pathname;
  const requestHeaders=new Headers(req.headers);
  // Identify the invocation, even for ordinary data reads with no inference run.
  requestHeaders.set("x-horizon-process",crypto.randomUUID());
  requestHeaders.set("x-horizon-caller",path.replace(
    /^(\/api\/(?:client|ask-threads|analyze-models|brand)|\/(?:ask|analyze|prep\/materials))\/[^/]+/,
    "$1/:id").replace(/(\/metrics)\/[^/]+$/, "$1/:metric"));
  if(path.startsWith("/api/")){
    requestHeaders.set("x-horizon-surface",usageSurface(path));
    return NextResponse.next({request:{headers:requestHeaders}});
  }
  const mode = req.nextUrl.searchParams.get("runtime");
  if (path!=="/" || !mode || !["horizon", "coworker", "models"].includes(mode))
    return NextResponse.next({request:{headers:requestHeaders}});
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
export const config = { matcher: ["/", "/api/:path*", "/analyze/:path*", "/ask/:path*", "/prep/materials/:path*", "/telemetry", "/callback", "/slack"] };
