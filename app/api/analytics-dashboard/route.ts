import { workspaceConnection } from "@/lib/salesforce/workspaceRuntime";
import { RuntimeAccessError } from "@/lib/salesforce/runtimeGrant";
export async function GET(req:Request) {
  const id=new URL(req.url).searchParams.get("id");
  if(!id || !/^0FK[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/i.test(id))return new Response(null,{status:400});
  try {
    const {instance}=await workspaceConnection();
    return Response.redirect(new URL("/analytics/dashboard/"+id,instance));
  } catch(e){return new Response("Salesforce session unavailable.",{status:e instanceof RuntimeAccessError?e.status:502});}
}
