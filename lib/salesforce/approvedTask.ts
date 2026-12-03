import { createHash } from "node:crypto";
import { getRedis } from "@/lib/redis";
import { createCrmTask, crmRows, TaskSubmissionRejected } from "@/lib/mcp/jdoOperations";
import { inferSalesforceObjectFromId } from "./recordLink";
import { hasSignedRuntimeIdentity } from "./runtimeGrant";
import type { StoredToken } from "./token";
import type { DraftAction } from "@/types/horizon";

interface ReceiptStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, condition?: "NX"): Promise<unknown>;
  del(key: string): Promise<number>;
}
const taskId = /^00T[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/;
const sfId = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/;

export async function createApprovedTask(action: DraftAction, banker: StoredToken,
  receipts: ReceiptStore | null = getRedis(), submit = createCrmTask) {
  const user = banker.user_id;
  if (!hasSignedRuntimeIdentity(banker) || !user || !/^005[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(user))
    return Response.json({error:"Sign in again to confirm the task owner."}, {status:401});

  const targetObject = typeof action.target_id === "string" && sfId.test(action.target_id)
    ? inferSalesforceObjectFromId(action.target_id) : null;
  const standalone = action.target_object === "Task" && action.target_id === "";
  if (action.kind !== "task" || typeof action.id !== "string" || !action.id || action.id.length > 512 ||
      (!standalone && (!targetObject || targetObject !== action.target_object ||
        !["Account","Case","Contact","Opportunity","Task"].includes(targetObject))) ||
      typeof action.title !== "string" || !action.title.trim() || action.title.length > 255 ||
      typeof action.body !== "string" || action.body.length > 32000)
    return Response.json({error:"Invalid follow-up task or target."}, {status:400});

  // Preserve existing account receipt keys across upgrades. The namespace
  // identifies the operation, and the validated target prefix identifies its type.
  const key = "horizon:task-receipt:" + createHash("sha256").update(JSON.stringify([
    banker.instance_url, user, action.id, action.target_id, action.title, action.body,
  ])).digest("hex");
  const redis = receipts;
  if (!redis) return Response.json({error:"The action receipt store is unavailable."}, {status:503});

  const confirmed = (id: string) => Response.json({
    result: JSON.stringify({status:"ok", id}),
    toolCalls: [{server:"platform.sobject-all",tool:"createSobjectRecord",isError:false}],
  });
  const pending = () => Response.json({
    error:"A submission is pending. Check the Salesforce task before retrying.",
  }, {status:409});

  // A Task cannot be another Task's WhatId. Carry forward its actual
  // relationship using the approving banker's read permissions.
  let links: {WhatId?: string; WhoId?: string} = {};
  if (targetObject === "Task") {
    const prior = await redis.get(key);
    if (prior) return taskId.test(prior) ? confirmed(prior) : pending();
    const [related] = await crmRows<{WhatId?:string;WhoId?:string}>(banker.access_token,
      `SELECT WhoId,WhatId FROM Task WHERE Id='${action.target_id}' LIMIT 1`);
    if (!related || (!related.WhatId && !related.WhoId))
      return Response.json({error:"The selected task has no accessible related record."}, {status:409});
    if (related.WhatId) links.WhatId = related.WhatId;
    if (related.WhoId) links.WhoId = related.WhoId;
  } else if (!standalone) {
    links = targetObject === "Contact" ? {WhoId:action.target_id} : {WhatId:action.target_id};
  }

  if (!await redis.set(key, "pending", "NX")) {
    const receipt = await redis.get(key);
    return receipt && taskId.test(receipt) ? confirmed(receipt) : pending();
  }

  let id: string;
  try {
    id = await submit(banker.access_token, {
      ...links, Subject:action.title, Description:action.body, OwnerId:user,
    });
  } catch (error) {
    if (error instanceof TaskSubmissionRejected) {
      await redis.del(key);
      return Response.json({error:error.message}, {status:502});
    }
    // An uncertain submission may already have reached Salesforce.
    return Response.json({error:"Salesforce did not confirm the task. Check your tasks before retrying."}, {status:502});
  }
  // If persisting the ID fails, the reservation still prevents a second create.
  await redis.set(key, id).catch(() => {});
  return confirmed(id);
}
