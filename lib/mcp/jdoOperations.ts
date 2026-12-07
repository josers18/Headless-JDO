import { AsyncLocalStorage } from "node:async_hooks";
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
  if (typeof value === "string") return value.trim() ? JSON.parse(value) : null;
  return value;
}

// Only a confirmed pre-dispatch failure or explicit Salesforce rejection permits retrying a write.
export class UnsupportedCrmObject extends Error {}
export class TaskSubmissionRejected extends Error {}

// Requests can make concurrent reads against the same endpoint. Share the
// handshake only within that request and only for the same bearer.
type Connections = Map<string, Map<Server, Promise<Client>>>;
const readSession = new AsyncLocalStorage<Connections>();

export async function withJdoReadSession<T>(work: () => Promise<T>): Promise<T> {
  if (readSession.getStore()) return work();
  const connections: Connections = new Map();
  try {
    return await readSession.run(connections, work);
  } finally {
    await Promise.allSettled([...connections.values()].flatMap(servers =>
      [...servers.values()].map(async connection => (await connection).close())
    ));
  }
}

async function connect(server: Server, token: string, signal: AbortSignal) {
  const client = new Client({name:"horizon", version:"1"});
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(JDO_MCP[server]), {
      requestInit: {headers:{Authorization:"Bearer "+token}},
    }), {signal});
    return client;
  } catch (error) {
    await client.close().catch(() => {});
    throw error;
  }
}

function readConnection(session: Connections, server: Server, token: string) {
  let servers = session.get(token);
  if (!servers) session.set(token, servers = new Map());
  let client = servers.get(server);
  if (!client) {
    client = connect(server, token, AbortSignal.timeout(18000));
    servers.set(server, client);
    client.catch(() => servers.delete(server));
  }
  return client;
}

/** A short optional lookup owns its handshake and cancellation deadline. */
export function withIndependentRead<T>(work: () => Promise<T>) {
  return readSession.exit(work);
}

export function existingReadConnection(server: Server, token: string) {
  return readSession.getStore()?.get(token)?.get(server);
}

export async function invoke(server: Server, name: string, args: JsonObject, token: string, signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(18000);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const isTaskWrite = name === "createSobjectRecord";
  const isUpdate = name === "updateSobjectRecord";
  const fields = isTaskWrite && object(args.body) ? {object:"Task",target:args.body.WhatId ?? args.body.WhoId} :
    isUpdate && object(args.body) ? {object:args["sobject-name"],target:args.id,fields:Object.keys(args.body)} : args;
  const session = !isTaskWrite && !isUpdate && readSession.getStore();
  const connection = session ? readConnection(session, server, token) : connect(server, token, stop);
  const client = await connection.catch(error => {
    if (isTaskWrite) throw new TaskSubmissionRejected("Could not connect to Salesforce MCP.");
    throw error;
  });
  try {
    const result = await observeMcpTool(server,name,fields,()=>client.callTool({name,arguments:args},undefined,{signal:stop}),args);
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
  } finally { if (!session) await client.close().catch(()=>{}); }
}

export async function crmRows<T = JsonObject>(token: string, query: string, signal?: AbortSignal): Promise<T[]> {
  const body = await invoke("platform.sobject-reads","soqlQuery",{q:query},token,signal);
  const rows = object(body) ? body.records ?? body.rows : body;
  if (!Array.isArray(rows) || !rows.every(object)) throw Error("Unexpected CRM query response.");
  return rows as T[];
}

export async function findCrmEntities(token: string, name: string, signal?: AbortSignal) {
  // Other punctuation can change SOSL grammar. Let SOQL handle those names.
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ]{1,99}$/u.test(name)) return [];
  const q = `FIND {"${name}*"} IN NAME FIELDS RETURNING Account(Id,Name,PersonContactId LIMIT 50), Contact(Id,Name LIMIT 50)`;
  const result = await invoke("platform.sobject-reads", "find", {q}, token, signal);
  if (!object(result) || !Array.isArray(result.searchRecords) || !result.searchRecords.every(object))
    throw Error("Unexpected Salesforce search response.");
  return result.searchRecords;
}

export async function dataRows(token: string, sql: string, signal?: AbortSignal): Promise<unknown[][]> {
  const body = await invoke("data.data-cloud-queries","post_dc_query_sql",{dataspace:"default",sql},token,signal);
  if (!object(body) || !Array.isArray(body.data) || !body.data.every(Array.isArray)) throw Error("Unexpected Data 360 query response.");
  return body.data;
}

export async function createCrmTask(token: string, fields: {WhatId?:string;WhoId?:string;Subject:string;Description:string;OwnerId:string}) {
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
