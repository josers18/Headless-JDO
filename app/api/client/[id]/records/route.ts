import { ensureFreshToken } from "@/lib/salesforce/token";
import { readProfileSections } from "@/lib/salesforce/profilePreview";

export async function GET(req: Request, {params}: {params: Promise<{id:string}>}) {
  const {id} = await params;
  if (!/^001[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(id)) return new Response(null,{status:400});
  const token = await ensureFreshToken();
  if (!token) return new Response(null,{status:401});
  return Response.json(await readProfileSections(id,token,req.signal),{headers:{"Cache-Control":"private, no-store"}});
}
