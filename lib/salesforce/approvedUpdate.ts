import { createHash, randomUUID } from "node:crypto";
import { getRedis } from "@/lib/redis";
import { invoke } from "@/lib/mcp/jdoOperations";
import { runAgentWithMcp } from "@/lib/llm/provider";
import { inferSalesforceObjectFromId } from "./recordLink";
import { hasSignedRuntimeIdentity } from "./runtimeGrant";
import type { StoredToken } from "./token";
import type { DraftAction } from "@/types/horizon";

type Fields = Record<string, string | number | boolean | null>;

function validFields(value: unknown): value is Fields {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const fields = Object.entries(value);
  return fields.length > 0 && fields.every(([key,v]) =>
    /^[A-Za-z][A-Za-z0-9_]*$/.test(key) && !["id","constructor","prototype"].includes(key.toLowerCase()) &&
    (v === null || ["boolean","string","number"].includes(typeof v)));
}

async function propose(action: DraftAction, token: StoredToken) {
  const result = await runAgentWithMcp({
    route:"prepare-update", salesforceToken:token.access_token, userId:token.user_id,
    system:"Prepare a Salesforce field-by-field update for banker review. Use the visible object schema. Translate only the changes explicitly requested in the supplied draft. Do not infer additional changes. Return only JSON {\"fields\":{\"FieldApiName\":value}}. If the request lacks a field or value, return {\"fields\":{}}.",
    messages:[{role:"user",content:JSON.stringify(action)}], maxIterations:3, maxTokens:2048,
  });
  try {return JSON.parse(result.text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, "")).fields;}
  catch {return null;}
}

export async function approvedUpdate(action: DraftAction, banker: StoredToken, reviewId: unknown,
  store: Pick<NonNullable<ReturnType<typeof getRedis>>, "set" | "getdel"> | null = getRedis(),
  prepare = propose, dispatch = invoke) {
  if (!hasSignedRuntimeIdentity(banker)) return Response.json({error:"Sign in again to update a record."},{status:401});
  if (action.kind !== "update" || !["Account","Contact","Opportunity","Task","Case"].includes(action.target_object) ||
      typeof action.target_id !== "string" || !/^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(action.target_id) ||
      inferSalesforceObjectFromId(action.target_id) !== action.target_object ||
      typeof action.title !== "string" || typeof action.body !== "string")
    return Response.json({error:"Invalid record update."},{status:400});
  if (!store) return Response.json({error:"The update review store is unavailable."},{status:503});

  const scope = createHash("sha256").update(JSON.stringify([
    banker.instance_url, banker.user_id, action.id, action.target_object, action.target_id, action.title, action.body,
  ])).digest("hex");
  const key = (review: string) => `horizon:update-review:${scope}:${review}`;

  if (reviewId === undefined) {
    const fields: unknown = await prepare(action, banker);
    if (!validFields(fields)) return Response.json({error:"Specify the field and its new value in this draft."},{status:422});
    const id = randomUUID();
    await store.set(key(id), JSON.stringify(fields), "EX", 600);
    return Response.json({review:{id, fields, object:action.target_object, recordId:action.target_id}},{status:202});
  }
  if (typeof reviewId !== "string" || !/^[a-f0-9-]{36}$/.test(reviewId))
    return Response.json({error:"Invalid update review."},{status:400});
  // Consume exactly the displayed patch once. Never dispatch values supplied
  // by the browser or request another model interpretation after confirmation.
  const serialized = await store.getdel(key(reviewId));
  if (!serialized) return Response.json({error:"This review expired or was already submitted. Check the record before starting a new review."},{status:409});
  const fields: unknown = JSON.parse(serialized);
  if (!validFields(fields)) return Response.json({error:"Invalid stored update review."},{status:409});
  try {
    const receipt = await dispatch("platform.sobject-all","updateSobjectRecord",{
      "sobject-name":action.target_object, id:action.target_id, body:fields,
    }, banker.access_token);
    if (receipt && typeof receipt === "object" && (("success" in receipt && receipt.success === false) ||
        "errorCode" in receipt || ("status_code" in receipt && Number(receipt.status_code) >= 400)))
      throw Error("Salesforce rejected the update.");
  } catch {
    return Response.json({error:"Salesforce did not confirm the update. Check the record before retrying."},{status:502});
  }
  return Response.json({result:JSON.stringify({status:"ok",id:action.target_id}),
    toolCalls:[{server:"platform.sobject-all",tool:"updateSobjectRecord",isError:false}]});
}
