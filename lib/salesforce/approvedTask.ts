import { createHash } from "node:crypto";
import { getRedis } from "@/lib/redis";
import { observeBackend } from "@/lib/serverActivity";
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
  const { bearer, instance, user } = await workspaceConnection();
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
        { server: "salesforce_crm", tool: "Create Task", isError: false },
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
  const res = await observeBackend(
    "Salesforce REST",
    "Create approved task",
    { object: "Task", target: action.target_id },
    () =>
      fetch(instance + "/services/data/v68.0/sobjects/Task", {
        method: "POST",
        cache: "no-store",
        signal: AbortSignal.timeout(18000),
        headers: {
          Authorization: "Bearer " + bearer,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          WhatId: action.target_id,
          Subject: action.title,
          Description: action.body,
          OwnerId: user,
        }),
      }),
  );
  if (!res.ok) {
    if (res.status >= 400 && res.status < 500) await redis.del(key);
    return Response.json(
      {
        error:
          "Salesforce returned HTTP " +
          res.status +
          ". Check the task before retrying.",
      },
      { status: res.status },
    );
  }
  const body = await res.json();
  if (
    body.success !== true ||
    typeof body.id !== "string" ||
    !/^00T[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(body.id)
  )
    return Response.json(
      {
        error:
          "Salesforce did not return a task receipt. Check the account before retrying.",
      },
      { status: 409 },
    );
  await redis.set(key, body.id, "EX", 86400);
  return confirmed(body.id);
}
