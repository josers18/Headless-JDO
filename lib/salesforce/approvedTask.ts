import { createHash } from "node:crypto";
import { getRedis } from "@/lib/redis";
import { createCrmTask, TaskSubmissionRejected } from "@/lib/mcp/jdoOperations";
import { workspaceConnection } from "./workspaceRuntime";
import type { DraftAction } from "@/types/horizon";

// The Coworker queue drafts account follow-ups. Execute the approved fields verbatim.
export async function createApprovedTask(action: DraftAction) {
  if (
    !/^001[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(action.target_id) ||
    typeof action.title !== "string" ||
    !action.title.trim() ||
    action.title.length > 255 ||
    typeof action.body !== "string" ||
    action.body.length > 32000
  )
    return Response.json({ error: "Invalid follow-up task." }, { status: 400 });
  const { mcpToken, instance, user } = await workspaceConnection();
  const redis = getRedis();
  if (!redis)
    return Response.json(
      { error: "The action receipt store is unavailable." },
      { status: 503 },
    );
  const key =
    "horizon:task-receipt:" +
    createHash("sha256")
      .update(
        JSON.stringify([
          instance,
          user,
          action.id,
          action.target_id,
          action.title,
          action.body,
        ]),
      )
      .digest("hex");
  const confirmed = (id: string) =>
    Response.json({
      result: JSON.stringify({ status: "ok", id }),
      toolCalls: [
        { server: "platform.sobject-all", tool: "createSobjectRecord", isError: false },
      ],
    });
  if (!(await redis.set(key, "pending", "EX", 86400, "NX"))) {
    const receipt = await redis.get(key);
    if (receipt && /^00T[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(receipt))
      return confirmed(receipt);
    return Response.json(
      {
        error:
          "A submission is pending. Check the Salesforce task before retrying.",
      },
      { status: 409 },
    );
  }
  let id: string;
  try {
    id = await createCrmTask(mcpToken, {
      WhatId:action.target_id, Subject:action.title, Description:action.body, OwnerId:user,
    });
  } catch (error) {
    if (error instanceof TaskSubmissionRejected) {
      await redis.del(key);
      return Response.json({error:error.message},{status:502});
    }
    // A network failure can follow a successful create. Keep the pending receipt.
    return Response.json({error:"Salesforce did not confirm the task. Check the account before retrying."},{status:502});
  }
  await redis.set(key,id,"EX",86400);
  return confirmed(id);
}
