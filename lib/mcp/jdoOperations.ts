import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { observeMcpTool } from "@/lib/serverActivity";
import { JDO_MCP } from "./urls";

type Server = keyof typeof JDO_MCP;
type JsonObject = Record<string, unknown>;
function object(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Work with the full structured payload. Reasoning-trail previews may truncate mid-record.
function decode(value: unknown): unknown {
  if (typeof value === "string") return JSON.parse(value);
  return value;
}

// Only a confirmed pre-dispatch failure or explicit Salesforce rejection permits retrying a write.
export class UnsupportedCrmObject extends Error {}
export class TaskSubmissionRejected extends Error {}

async function invoke(server: Server, name: string, args: JsonObject, token: string, signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(18000);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const isTaskWrite = name === "createSobjectRecord";
  const fields = isTaskWrite && object(args.body) ? {object:"Task",target:args.body.WhatId} : args;
  const client = new Client({name:"horizon", version:"1"});
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(JDO_MCP[server]), {
      requestInit:{headers:{Authorization:"Bearer "+token},signal:stop},
    }), {signal:stop}).catch(error => {
      if (isTaskWrite) throw new TaskSubmissionRejected("Could not connect to Salesforce MCP.");
      throw error;
    });
    const result = await observeMcpTool(server,name,fields,()=>client.callTool({name,arguments:args},undefined,{signal:stop}));
    const blocks = Array.isArray(result.content) ? result.content : [];
    if (result.isError) {
      const details = blocks.find(block => block.type === "text")?.text;
      if (name === "soqlQuery" && typeof details === "string" && /\bINVALID_TYPE\b/.test(details))
        throw new UnsupportedCrmObject("CRM object unavailable.");
      if (isTaskWrite && typeof details === "string" &&
        /"errorCode"\s*:\s*"(?:REQUIRED_FIELD_MISSING|INVALID_FIELD|FIELD_CUSTOM_VALIDATION_EXCEPTION|INSUFFICIENT_ACCESS_ON_CROSS_REFERENCE_ENTITY)"/.test(details))
        throw new TaskSubmissionRejected("Salesforce rejected the task fields or access.");
      throw Error(server+"."+name+" failed.");
    }
    let payload = result.structuredContent ?? decode(blocks.find(block => block.type === "text")?.text);
    if (object(payload) && "defaultExc" in payload) payload = decode(payload.defaultExc);
    if (object(payload) && "result" in payload) payload = decode(payload.result);
    return payload;
  } finally { await client.close().catch(()=>{}); }
}

export async function crmRows<T = JsonObject>(token: string, query: string, signal?: AbortSignal): Promise<T[]> {
  const body = await invoke("platform.sobject-reads","soqlQuery",{q:query},token,signal);
  const rows = object(body) ? body.records ?? body.rows : body;
  if (!Array.isArray(rows) || !rows.every(object)) throw Error("Unexpected CRM query response.");
  return rows as T[];
}

export async function dataRows(token: string, sql: string, signal?: AbortSignal): Promise<unknown[][]> {
  const body = await invoke("data.data-cloud-queries","post_dc_query_sql",{dataspace:"default",sql},token,signal);
  if (!object(body) || !Array.isArray(body.data) || !body.data.every(Array.isArray)) throw Error("Unexpected Data 360 query response.");
  return body.data;
}

export async function createCrmTask(token: string, fields: {WhatId:string;Subject:string;Description:string;OwnerId:string}) {
  const receipt = await invoke("platform.sobject-all","createSobjectRecord",{"sobject-name":"Task",body:fields},token);
  if (!object(receipt) || receipt.success !== true || typeof receipt.id !== "string" ||
      !/^00T[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(receipt.id)) {
    throw Error("Missing Salesforce task receipt.");
  }
  return receipt.id;
}

export class DispatchReadError extends Error {
  constructor(readonly status: number) { super("Headless 360 read returned HTTP "+status); }
}

export async function dispatchRead(token: string, path: string, queryParams: Record<string,string>, signal?: AbortSignal) {
  const response = await invoke("platform.headless-360","dispatch_readonly",{method:"GET",url:path,queryParams},token,signal);
  if (!object(response) || typeof response.status_code !== "number") throw Error("Unexpected Headless 360 response.");
  if (response.status_code < 200 || response.status_code >= 300) throw new DispatchReadError(response.status_code);
  const body = decode(response.body);
  if (!object(body)) throw Error("Missing Headless 360 record response.");
  return body;
}
