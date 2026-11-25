import { NextRequest } from "next/server";
import { ensureFreshToken } from "@/lib/salesforce/token";
import { websitePalette, websiteLogo } from "@/lib/branding/website-palette.mjs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ operation: string }> },
) {
  if (!(await ensureFreshToken())) return new Response(null, { status: 401 });
  const site = req.nextUrl.searchParams.get("site") || "";
  if (site.length > 253 || !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(site))
    return new Response(null, { status: 400 });
  const { operation } = await context.params;
  try {
    if (operation === "palette")
      return Response.json(await websitePalette(site), {
        headers: { "Cache-Control": "private, max-age=300" },
      });
    if(operation==="logo"){
      const logo=await websiteLogo(site);
      return logo ? new Response(new Uint8Array(logo),{headers:{"Content-Type":"image/png","Cache-Control":"private, max-age=86400","X-Content-Type-Options":"nosniff"}}) : new Response(null,{status:404,headers:{"Cache-Control":"private, max-age=300"}});
    }
    if (operation !== "favicon") return new Response(null, { status: 404 });
    const url = new URL("https://t0.gstatic.com/faviconV2");
    url.search = new URLSearchParams({
      client: "SOCIAL",
      type: "FAVICON",
      fallback_opts: "TYPE,SIZE,URL",
      size: "128",
      url: "https://" + site,
    }).toString();
    const response = await fetch(url, {
      signal: AbortSignal.timeout(9000),
      redirect: "error",
    });
    const mime = response.headers.get("content-type")?.split(";")[0] || "";
    if (
      !response.ok ||
      ![
        "image/png",
        "image/jpeg",
        "image/x-icon",
        "image/vnd.microsoft.icon",
        "image/webp",
      ].includes(mime)
    )
      return new Response(null, { status: 404 });
    return new Response(response.body, {
      headers: {
        "Content-Type": mime,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return Response.json(
      { error: "Website could not be read." },
      { status: 502 },
    );
  }
}
