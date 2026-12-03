import { withJdoReadSession } from "@/lib/mcp/jdoOperations";
import { ensureFreshToken } from "@/lib/salesforce/token";
import { readProfileInsights } from "@/lib/salesforce/profileInsights";

export async function GET(req:Request,{params}:{params:Promise<{id:string}>}) {
  const {id} = await params;
  if (!/^001[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(id)) return new Response(null,{status:400});
  const token = await ensureFreshToken();
  if (!token) return new Response(null,{status:401});
  const signal = AbortSignal.any([req.signal,AbortSignal.timeout(18000)]);
  return Response.json(await withJdoReadSession(() => readProfileInsights(id,token,signal)),{headers:{"Cache-Control":"private, no-store"}});
}
