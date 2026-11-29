import { activityChannel } from "@/lib/serverActivity";
import { getRedis } from "@/lib/redis";
import { workspaceConnection } from "@/lib/salesforce/workspaceRuntime";
import { lookupUsage, runIdPattern } from "@/lib/salesforce/usageLookup";

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("run");
  if (!id || !runIdPattern.test(id)) return new Response(null,{status:400});
  const channel = await activityChannel();
  if (!channel) return new Response(null,{status:401});
  const refs = await getRedis()?.smembers(channel + ":usage:" + id);
  if (!refs?.length) return Response.json({status:"unavailable"});
  try {
    const {instance,bearer} = await workspaceConnection();
    const usage = await lookupUsage(refs,instance,bearer);
    return Response.json({status:usage?"reported":"pending",usage});
  } catch {
    return Response.json({status:"lookup failed"},{status:502});
  }
}
