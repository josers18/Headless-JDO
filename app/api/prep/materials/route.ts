import { withJdoReadSession } from "@/lib/mcp/jdoOperations";
import { findPrepMaterials, prepChannels, validChannelId } from "@/lib/salesforce/prepMaterials";
import { ensureFreshToken } from "@/lib/salesforce/token";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(req: Request) {
  const token = await ensureFreshToken();
  if (!token) return new Response(null, { status: 401 });
  const page = Number(new URL(req.url).searchParams.get("page") ?? 0);
  if (!Number.isSafeInteger(page) || page < 0) return new Response(null, { status: 400 });
  try {
    return Response.json(await prepChannels(token.access_token, page, req.signal), { headers });
  } catch { return new Response(null, { status: 502 }); }
}

export async function POST(req: Request) {
  const token = await ensureFreshToken();
  if (!token) return new Response(null, { status: 401 });
  const body = await req.json().catch(() => null);
  const topic = typeof body?.topic === "string" ? body.topic.trim() : "";
  const channel = body?.channelId;
  const page = body?.page ?? 0;
  if ((channel !== undefined && (typeof channel !== "string" || !validChannelId(channel))) ||
    !Number.isSafeInteger(page) || page < 0 || !topic || topic.length > 160) return new Response(null, { status: 400 });
  try {
    return Response.json(await withJdoReadSession(() => findPrepMaterials(token.access_token, topic, req.signal, channel, page)), { headers });
  } catch {
    return new Response(null, { status: 502 });
  }
}
