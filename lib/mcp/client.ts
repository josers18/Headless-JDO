import { observeMcpTool } from "@/lib/serverActivity";
import { existingReadConnection } from "./jdoOperations";
import { inferSalesforceObjectFromId } from "@/lib/salesforce/recordLink";
/**
 * lib/mcp/client.ts — thin wrapper over the official MCP SDK client.
 *
 * Opens one StreamableHTTP-backed `Client` per Salesforce-hosted MCP server,
 * bearer-authed with a Salesforce access token. Exposes:
 *   - connectMcpClients(token): Promise<McpRegistry>
 *   - McpRegistry.listAllTools()
 *   - McpRegistry.callTool(qualifiedName, args)
 *   - McpRegistry.close()
 *
 * Qualified tool names use a `__` (double underscore) separator, e.g.
 *   salesforce_crm__get_record
 *   data_360__execute_query
 *   tableau_next__analyze_data
 * That's the stable string we hand to the LLM and accept back in tool_calls.
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { DraftAction, McpServerName } from "@/types/horizon";
import { mcpServerForEndpoint, isTableauReadTool, JDO_MCP, MCP_URLS } from "@/lib/mcp/urls";
import {
  classifyDcFieldKind,
  dcFieldKindToCompactTy,
} from "@/lib/llm/dataCloudSchema";
import { log } from "@/lib/log";

const TOOL_SEP = "__";

export interface McpToolDef {
  server: McpServerName;
  name: string;
  qualifiedName: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export interface McpCallResult {
  server: McpServerName;
  tool: string;
  isError: boolean;
  content: unknown;
  // Short, UI-facing preview (≤ 2KB). Safe to display in the reasoning trail.
  textPreview: string;
  // Full-size payload the model sees as tool-result content. Larger than
  // textPreview so the model does not have to work from a truncated view
  // — critical for schema-introspection tools like data_360.getDcMetadata
  // whose responses contain dozens of DMOs and would be cut off mid-table
  // at 2KB, forcing the model to hallucinate table/column names from
  // training. Bounded to keep us inside Heroku Inference's context window.
  modelText: string;
}

export interface McpRegistry {
  servers: McpServerName[];
  listAllTools(): Promise<McpToolDef[]>;
  callTool(qualifiedName: string, args: Record<string, unknown>): Promise<McpCallResult>;
  close(): Promise<void>;
}

const SF_SERVERS: ReadonlyArray<McpServerName> = [
  "salesforce_crm",
  "data_360",
  "tableau_next",
] as const;

interface EndpointSpec {
  url: string;
  /**
   * `streamable` = modern MCP Streamable HTTP (single POST-able endpoint).
   * `sse`        = legacy MCP SSE transport (GET /sse → event: endpoint, then
   *                 POST /message?sessionId=...).
   * `auto`       = try streamable first, fall back to sse on 405/404.
   */
  transport: "streamable" | "sse" | "auto";
}

function endpointFor(server: McpServerName, approvedWrite: boolean): EndpointSpec {
  if (server === "account_snapshot") throw Error("Legacy snapshot server unavailable.");
  if (server === "salesforce_crm" && approvedWrite) return {url:JDO_MCP["platform.sobject-all"],transport:"streamable"};
  if (server === "search_agent") throw Error("Search Agent uses the Agent API.");
  if (server === "heroku_toolkit") {
    const base = (process.env.INFERENCE_URL ?? "").replace(/\/$/, "");
    return { url: `${base}/mcp/sse`, transport: "sse" };
  }
  // SF hosted MCPs at api.salesforce.com speak Streamable HTTP.
  return { url: MCP_URLS[server], transport: "auto" };
}

async function buildTransport(
  spec: EndpointSpec,
  token: string,
  signal: AbortSignal | undefined
): Promise<Transport> {
  const authHeader: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  const url = new URL(spec.url);

  if (spec.transport === "sse") {
    return new SSEClientTransport(url, {
      requestInit: { headers: authHeader, signal },
      eventSourceInit: {
        // why: EventSource by default does not send Authorization. The MCP
        // SDK intercepts the fetch; we still pass our headers via requestInit
        // above, but the EventSource initiator also needs the token. Providing
        // a fetch override here ensures the SSE GET is authed.
        fetch: (u, init) =>
          fetch(u, {
            ...init,
            headers: { ...(init?.headers ?? {}), ...authHeader },
          }),
      },
    });
  }

  // streamable or auto → start with StreamableHTTP.
  return new StreamableHTTPClientTransport(url, {
    requestInit: { headers: authHeader, signal },
  });
}

async function openOne(
  server: McpServerName,
  token: string,
  signal?: AbortSignal,
  approvedWrite = false
): Promise<Client> {
  const spec = endpointFor(server, approvedWrite);
  const connect = async (transport: Transport) => {
    const client = new Client(
      { name: "horizon", version: "0.1.0" },
      { capabilities: {} }
    );
    await client.connect(transport);
    return client;
  };

  try {
    return await connect(await buildTransport(spec, token, signal));
  } catch (err) {
    // Fallback: if auto and Streamable failed with 4xx that looks like "wrong
    // transport" (405 Method Not Allowed, 404 Not Found on /), try SSE.
    if (spec.transport === "auto" && isTransportMismatch(err)) {
      log.info("mcp.transport.fallback", { server, from: "streamable", to: "sse" });
      const sseUrl = deriveSseUrl(spec.url);
      const sseTransport = await buildTransport(
        { url: sseUrl, transport: "sse" },
        token,
        signal
      );
      return await connect(sseTransport);
    }
    throw err;
  }
}

function isTransportMismatch(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  // True transport mismatch = Streamable HTTP POST rejected as Method Not
  // Allowed. A 404 with "Server definition not found" is NOT a transport
  // problem — the gateway is telling us the server isn't registered for
  // this token, so falling back to SSE just produces another failure at
  // a different URL and doubles the error noise. Match the verbose phrase
  // explicitly (SDK includes "Method not allowed" in the error text for
  // genuine transport-wrong cases).
  if (/Server definition not found/i.test(msg)) return false;
  return /\b405\b|Method not allowed|Method Not Allowed/i.test(msg);
}

function deriveSseUrl(streamableUrl: string): string {
  // Heuristic: if the streamable URL ends at `/mcp`, legacy SSE lives at
  // `/mcp/sse`. Otherwise leave as-is.
  if (streamableUrl.endsWith("/mcp")) return `${streamableUrl}/sse`;
  return streamableUrl;
}

export interface ConnectOptions {
  /** Salesforce bearer for the 3 SF MCPs. Required. */
  salesforceToken: string;
  /** Include the Heroku Inference toolkit as a 4th MCP server if INFERENCE_* are set. */
  includeHerokuToolkit?: boolean;
  /** Approved record actions use the write-capable CRM endpoint. */
  approvedWrite?: boolean;
  approvedDraft?: DraftAction;
  includeCrmAnalytics?: boolean;
  /** Only connect to these servers and only expose the listed tools. */
  toolScope?: Partial<Record<McpServerName, readonly string[]>>;
  /** Abort in-flight connects. */
  signal?: AbortSignal;
}

function matchesApprovedDraft(draft: DraftAction | undefined, tool: string, args: Record<string, unknown>) {
  if (!draft || typeof draft.body !== "string" || typeof draft.title !== "string" ||
      !/^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/.test(draft.target_id) ||
      !args.body || typeof args.body !== "object" || Array.isArray(args.body)) return false;
  const body = args.body as Record<string, unknown>;
  const object = args["sobject-name"];
  const target = inferSalesforceObjectFromId(draft.target_id);
  if (!target || !["Account", "Contact", "Opportunity", "Task", "Case"].includes(target)) return false;
  if (!["Note", "Email"].includes(draft.target_object) && target !== draft.target_object) return false;
  const matchesFields = (required: Record<string, unknown>) =>
    Object.keys(body).length === Object.keys(required).length &&
    Object.entries(required).every(([key, value]) => body[key] === value);
  if (tool !== "createSobjectRecord") return false;
  if (draft.kind === "update" && String(draft.target_object) === "Note")
    return object === "Note" && matchesFields({ParentId:draft.target_id, Title:draft.title, Body:draft.body, IsPrivate:true});
  if (draft.kind === "email") {
    if (object !== "EmailMessage") return false;
    const email = {Subject:draft.title, TextBody:draft.body, Status:"5"};
    if (target === "Contact")
      return Array.isArray(body.ToIds) && body.ToIds.length === 1 && body.ToIds[0] === draft.target_id &&
        matchesFields({...email, ToIds:body.ToIds});
    const relation = target === "Case" ? "ParentId" : "RelatedToId";
    return matchesFields({...email, [relation]:draft.target_id});
  }
  const relation = draft.target_id.startsWith("003") ? "WhoId" : "WhatId";
  return draft.kind === "call" && object === "Task" &&
    matchesFields({[relation]:draft.target_id, Subject:draft.title, Description:draft.body});
}

export async function connectMcpClients(
  opts: ConnectOptions
): Promise<McpRegistry> {
  const { salesforceToken, includeHerokuToolkit = true, signal } = opts;

  const servers = opts.toolScope ? Object.keys(opts.toolScope) as McpServerName[] : SF_SERVERS;
  const plan: Array<{ server: McpServerName; token: string }> = servers.map(
    (s) => ({ server: s, token: salesforceToken })
  );
  if (!opts.toolScope && opts.includeCrmAnalytics) {
    plan.push({ server: "crm_analytics", token: salesforceToken });
  }
  const inferenceKey = process.env.INFERENCE_KEY;
  if (
    process.env.INFERENCE_PROVIDER !== "bedrock" &&
    !opts.toolScope && includeHerokuToolkit &&
    inferenceKey &&
    process.env.INFERENCE_URL
  ) {
    plan.push({ server: "heroku_toolkit", token: inferenceKey });
  }

  // Connect in parallel; surface partial failures as warnings, not fatals.
  // Per-server connect cap so a stuck handshake can't eat the whole
  // request's H12 budget — 8s leaves plenty of room for the fastest SF
  // MCPs to connect (<500ms typical) and still lets a slow server fail
  // before other sections' routes fire their own connects.
  const CONNECT_TIMEOUT_MS = 8_000;
  const borrowed = new Set<Client>();
  const settled = await Promise.allSettled(
    plan.map(({ server, token }) => {
      const endpoint = !opts.approvedWrite && opts.toolScope && mcpServerForEndpoint(endpointFor(server, false).url);
      const shared = endpoint && existingReadConnection(endpoint as keyof typeof JDO_MCP, token);
      const client = shared ? shared.then(c => { borrowed.add(c); return c; }) : openOne(server, token, signal, opts.approvedWrite);
      let timer: ReturnType<typeof setTimeout>;
      let timedOut = false;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          reject(new Error(`mcp.connect.timeout — ${server} exceeded ${CONNECT_TIMEOUT_MS}ms`));
        }, CONNECT_TIMEOUT_MS);
      });
      const connect = client.then(async connected => {
        if (timedOut && !shared) await connected.close().catch(() => {});
        return {server, client: connected};
      });
      return Promise.race([connect, timeout]).finally(() => clearTimeout(timer));
    })
  );
  const clients = new Map<McpServerName, Client>();
  const failedSf: Array<{ server: McpServerName; error: string }> = [];
  for (let i = 0; i < settled.length; i++) {
    const entry = settled[i];
    const planned = plan[i];
    if (!entry || !planned) continue;
    if (entry.status === "fulfilled") {
      clients.set(entry.value.server, entry.value.client);
    } else {
      const errStr = String(entry.reason);
      log.warn("mcp.connect.failed", {
        server: planned.server,
        error: errStr,
      });
      if (planned.server !== "heroku_toolkit") {
        failedSf.push({ server: planned.server, error: errStr });
      }
    }
  }

  if (clients.size === 0) {
    throw new Error("mcp: no servers connected");
  }

  // why: if ALL Salesforce MCPs failed but heroku_toolkit succeeded, the
  // registry is non-empty and the agent loop proceeds silently with only
  // generic toolkit tools — the LLM then has no way to answer CRM / Data
  // Cloud / Tableau questions, so it hallucinates plausible-sounding
  // answers with fabricated client names and Salesforce Ids. That footgun
  // is a demo-killer; we detected it in the live Heroku logs when a stale
  // probe token triggered 3× `Invalid token` responses followed by a
  // successful `ask.done` with tools=0.
  //
  // When every SF server fails with an auth-looking error, throw a clear
  // re-auth message. makeSseStream surfaces this as the error event and
  // the client's 401 handler prompts a /api/connect trip.
  const anySfConnected = [...clients.keys()].some(s => s !== "heroku_toolkit");
  if (!anySfConnected && failedSf.length > 0) {
    const authShaped = failedSf.some(({ error }) =>
      /invalid token|unauthorized|401|expired|forbidden|403/i.test(error)
    );
    const msg = authShaped
      ? "Salesforce session expired. Visit /api/connect to reactivate."
      : `Salesforce MCP servers unreachable (${failedSf.map((f) => f.server).join(", ")}). Check network / ECA config.`;
    // Best-effort close the toolkit client so we don't leak it.
    await Promise.allSettled(
      [...clients.values()].map((c) => c.close().catch(() => {}))
    );
    throw new Error(msg);
  }

  // Cache of qualified-name → server+tool-name for fast dispatch.
  let toolIndex: Map<string, { server: McpServerName; name: string }> | null =
    null;

  async function listAllTools(): Promise<McpToolDef[]> {
    const out: McpToolDef[] = [];
    const idx = new Map<string, { server: McpServerName; name: string }>();
    await Promise.all(
      [...clients.entries()].map(async ([server, c]) => {
        try {
          const res = await c.listTools();
          for (const t of res.tools) {
            if (opts.toolScope && !opts.toolScope[server]?.includes(t.name)) continue;
            if (server === "tableau_next" && !isTableauReadTool(t.name)) continue;
            const qualifiedName = `${server}${TOOL_SEP}${t.name}`;
            out.push({
              server,
              name: t.name,
              qualifiedName,
              description: t.description,
              inputSchema: (t.inputSchema as Record<string, unknown>) ?? {
                type: "object",
                properties: {},
              },
            });
            idx.set(qualifiedName, { server, name: t.name });
          }
        } catch (e) {
          log.warn("mcp.listTools.failed", {
            server,
            error: String(e),
          });
        }
      })
    );
    toolIndex = idx;
    return out;
  }

  let mutationDispatched = false;
  async function callTool(
    qualifiedName: string,
    args: Record<string, unknown>
  ): Promise<McpCallResult> {
    if (!toolIndex) await listAllTools();
    const entry = toolIndex?.get(qualifiedName);
    if (!entry) {
      throw new Error(`mcp: unknown tool ${qualifiedName}`);
    }
    if (opts.approvedWrite) {
      if (mutationDispatched || !matchesApprovedDraft(opts.approvedDraft, entry.name, args))
        throw new Error("This operation or its fields do not match the approved draft.");
      mutationDispatched = true;
    }
    return callViaClient(entry.server, entry.name, args);
  }

  async function callViaClient(
    server: McpServerName,
    name: string,
    args: Record<string, unknown>
  ): Promise<McpCallResult> {
    const c = clients.get(server);
    if (!c) throw new Error(`mcp: server ${server} not connected`);
    const timeoutMs = timeoutMsFor(server, name);
    // AbortController so we can actually cancel the hung HTTP request on
    // our side in addition to relying on the SDK's internal timeout. Both
    // the signal and the timeout are forwarded through RequestOptions —
    // whichever fires first, the SDK's protocol layer rejects the request
    // promise with a concrete error (McpError RequestTimeout or AbortError)
    // that our catch block below shapes into { isError: true }.
    const controller = new AbortController();
    const abortTimer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const endpoint = endpointFor(server, opts.approvedWrite === true).url;
      const res = await observeMcpTool(mcpServerForEndpoint(endpoint) ?? server,name,args,()=>c.callTool(
        { name, arguments: args },
        undefined,
        {
          timeout: timeoutMs,
          signal: controller.signal,
        }
      ));
      // MCP content is an array of TextContent | ImageContent | etc.
      const content = res.content as unknown;
      const textPreview = extractTextPreview(content, 2_000);
      // Two-stage compaction for modelText:
      //   1. Per-tool compact projection — drops fields the model does
      //      not need (displayName, primaryKeys, category, field types)
      //      while keeping everything required for schema-grounded SQL.
      //      Cuts getDcMetadata payload ~70% so one turn no longer
      //      blows through Heroku Inference's 800K tokens-per-minute
      //      quota. No-op for other tools.
      //   2. Budget slice + truncation marker — same as before.
      const projected = projectForModel(server, name, content);
      const modelText = extractTextPreview(projected, modelBudgetFor(server, name));
      const isError = res.isError === true;
      return { server, tool: name, isError, content, textPreview, modelText };
    } catch (e) {
      // Normalize the error message so the breaker recognizes timeouts.
      // The SDK throws McpError with code -32001 (RequestTimeout) when
      // its internal timer fires, or an AbortError when our controller
      // fires first; both are tripped by the existing 504/timeout/
      // mcp-error regexes in isTrippedError.
      const raw = e instanceof Error ? e.message : String(e);
      const isTimeout =
        controller.signal.aborted ||
        /\bRequestTimeout\b|\btimed?[\s_]?out\b|-32001/i.test(raw);
      const msg = isTimeout
        ? `504 Gateway Timeout — ${server}.${name} exceeded ${timeoutMs}ms`
        : raw;
      return {
        server,
        tool: name,
        isError: true,
        content: null,
        textPreview: msg,
        modelText: msg,
      };
    } finally {
      clearTimeout(abortTimer);
    }
  }

  async function close() {
    await Promise.allSettled(
      [...clients.values()].filter(c => !borrowed.has(c)).map((c) => c.close().catch(() => {}))
    );
  }

  return {
    servers: [...clients.keys()],
    listAllTools,
    callTool,
    close,
  };
}

function extractTextPreview(content: unknown, maxChars: number): string {
  const raw = flattenTextContent(content);
  if (raw.length <= maxChars) return raw;
  // Silent truncation is the exact failure we spent today fixing — the
  // model ends up guessing at schema because it thinks the response is
  // complete. Append an explicit marker so the model knows more data
  // exists and can narrow the next call (e.g. by DMO category).
  const truncatedNote = `\n\n[RESPONSE TRUNCATED at ${maxChars.toLocaleString()} chars — ${raw.length.toLocaleString()} total. Re-call this tool with narrower arguments (e.g. a category filter or a specific object name) to see the remainder.]`;
  return raw.slice(0, maxChars - truncatedNote.length) + truncatedNote;
}

function flattenTextContent(content: unknown): string {
  if (!Array.isArray(content)) return JSON.stringify(content);
  const texts: string[] = [];
  for (const part of content) {
    const p = part as { type?: string; text?: string };
    if (p?.type === "text" && typeof p.text === "string") {
      texts.push(p.text);
    }
  }
  if (texts.length === 0) return JSON.stringify(content);
  return texts.join("\n");
}

// Per-tool call timeout. Forwarded via the MCP SDK's native RequestOptions
// (timeout + AbortSignal) so a hung upstream HTTP request is actually
// cancelled, not just abandoned. The SDK's DEFAULT_REQUEST_TIMEOUT_MSEC
// is 60s — longer than Heroku's 30s H12 dyno clock — so we MUST override.
// Sizing:
//   - Schema reads (getDcMetadata, describe) are the slowest legitimate
//     calls — give them the most headroom.
//   - SQL / analyze round-trips bounded by the query engine — 10–12s.
//   - SOQL is normally sub-second; 8s is a forgiving ceiling.
const TIMEOUT_METADATA_MS = 15_000;
const TIMEOUT_DC_SQL_MS = 10_000;
// tableau_next analyze is a natural-language Q&A against a semantic model
// and runs an LLM round-trip server-side. We've bumped this through 12s →
// 20s → 25s → 40s as the server-side Q&A engine got slower under load. All
// agent routes that call analyze stream via SSE from first byte, so the
// Heroku H12 30s idle dyno timer doesn't apply — bytes are flowing the
// whole time the analyze is in flight (text_delta + tool_use events from
// preceding tool calls), so the connection stays warm. The cap is here
// purely so a wedged Tableau call eventually fails the breaker instead of
// blocking the loop indefinitely.
// (Analyze surface uses 45s via firstPartyTableauNext.ts — single-tool
// turn so it can afford the wider window.)
const TIMEOUT_TABLEAU_ANALYZE_MS = 40_000;
const TIMEOUT_SOQL_MS = 8_000;
const TIMEOUT_DEFAULT_MS = 10_000;

function timeoutMsFor(server: McpServerName, tool: string): number {
  if (server === "data_360" && /^(getDcMetadata|get_dc_metadata)/i.test(tool))
    return TIMEOUT_METADATA_MS;
  if (
    server === "data_360" &&
    /^(postDcQuerySql|post_dc_query_sql)/i.test(tool)
  )
    return TIMEOUT_DC_SQL_MS;
  if (
    server === "tableau_next" &&
    /(analyzeSemantic|^analyze_data$|^analyze$)/i.test(tool)
  )
    return TIMEOUT_TABLEAU_ANALYZE_MS;
  if (server === "salesforce_crm" && /^soqlQuery/i.test(tool))
    return TIMEOUT_SOQL_MS;
  return TIMEOUT_DEFAULT_MS;
}

// Per-tool model-text budget. Schema-introspection responses (getDcMetadata,
// describeSObject, list-DMOs, etc.) contain dense, non-redundant structure
// the model must read to avoid hallucinating tables and columns.
//
// Sizing is constrained by TWO things, not just context window:
//   - 200K-token context window (~800K chars of JSON)
//   - 800K tokens-per-minute Heroku Inference quota, shared across ALL
//     tool calls in the turn plus system prompt, prior-turn history,
//     and the model's output. A single Pulse turn can easily stack
//     3–5 tool calls plus prior context plus output — at 40K tokens
//     per schema response we trip the TPM quota within two-to-three
//     regenerations per minute.
//
// Mitigation: projectForModel() compacts getDcMetadata to
// { name, fields: [name] } shape (dropping displayName, primaryKeys,
// category, field types) so each DMO entry shrinks from ~400 bytes to
// ~80 bytes — about a 5x reduction. After that projection, 64KB of
// text holds ~800 DMOs with ~50 fields each, which covers every real
// org we expect. Larger responses still get a truncation marker and
// the model is instructed to narrow the next call.
const METADATA_BUDGET_CHARS = 64_000;
const SCHEMA_BUDGET_CHARS = 32_000;
const DEFAULT_BUDGET_CHARS = 2_000;

function modelBudgetFor(server: McpServerName, tool: string): number {
  if (server === "data_360" && /^(getDcMetadata|get_dc_metadata)/i.test(tool))
    return METADATA_BUDGET_CHARS;
  if (
    server === "salesforce_crm" &&
    /^(describeSObject|getObjectSchema)/i.test(tool)
  )
    return SCHEMA_BUDGET_CHARS;
  return DEFAULT_BUDGET_CHARS;
}

/**
 * Project a tool response into the minimum shape the model needs
 * before it is sliced to budget. For most tools this is the identity
 * — the caller's prompt has told the model to read the raw payload,
 * and we must not lie about what the MCP returned.
 *
 * For getDcMetadata specifically, the response has a dense, fixed
 * shape and the model only needs names to write SQL and to refer to
 * tables/columns in prose. displayName, primaryKeys, category, and
 * field types are noise the preflight re-derives from the SQL itself
 * and that the narrative never quotes. We strip them to reclaim
 * tokens against the TPM quota. The projection is lossless for SQL
 * correctness — every table name and every field name survives.
 */
function projectForModel(
  server: McpServerName,
  tool: string,
  content: unknown
): unknown {
  if (server !== "data_360") return content;
  const isMetadata = /^(getDcMetadata|get_dc_metadata)/i.test(tool);
  const isQuery = /^(postDcQuerySql|post_dc_query_sql)/i.test(tool);
  if (!isMetadata && !isQuery) return content;
  if (!Array.isArray(content)) return content;
  const out: unknown[] = [];
  for (const part of content) {
    const p = part as { type?: string; text?: string };
    if (p?.type !== "text" || typeof p.text !== "string") {
      out.push(part);
      continue;
    }
    const text = isMetadata
      ? compactDcMetadataText(p.text)
      : unwrapPostDcQuerySql(p.text);
    out.push({ type: "text", text });
  }
  return out;
}

/**
 * Unwrap the `{"defaultExc": "..."}` envelope that Data Cloud wraps
 * around post_dc_query_sql results. The inner string is JSON with the
 * real `{data, metadata, responseCode}` payload — without this, the
 * model sees only the envelope + metadata slice and reports "no
 * results" even when rows exist. Parse failures fall back to the
 * original text so we never hide data from the model.
 */
function unwrapPostDcQuerySql(rawText: string): string {
  try {
    const outer = JSON.parse(rawText) as { defaultExc?: unknown };
    if (typeof outer?.defaultExc !== "string") return rawText;
    try {
      const inner = JSON.parse(outer.defaultExc);
      if (inner && typeof inner === "object") {
        return JSON.stringify(inner);
      }
    } catch {
      /* fall through */
    }
  } catch {
    /* fall through */
  }
  return rawText;
}

/**
 * Rewrite a getDcMetadata JSON string down to roughly
 *   { metadata: [ { name, fields: [ { name, ty? } ] } ] }
 * preserving array order so the dataCloudSchema snapshot ingest still
 * works and so the model sees the org's tables in the same sequence
 * as the raw response. Parse failures fall back to the original text
 * — we never want compression to silently hide schema from the model.
 */
function compactDcMetadataText(rawText: string): string {
  try {
    const parsed = JSON.parse(rawText) as unknown;
    const rows = pickDcMetadataArray(parsed);
    if (!rows) return rawText;
    const compact = rows.map((row) => {
      if (!row || typeof row !== "object") return row;
      const r = row as Record<string, unknown>;
      const name = typeof r.name === "string" ? r.name : undefined;
      const fieldsRaw = Array.isArray(r.fields) ? r.fields : [];
      const fields: Array<{ name: string; ty?: string }> = [];
      for (const f of fieldsRaw) {
        if (f && typeof f === "object") {
          const fr = f as Record<string, unknown>;
          const fn = fr.name;
          if (typeof fn !== "string") continue;
          const k = classifyDcFieldKind(
            fr.type ?? fr.dataType ?? fr.data_type
          );
          const ty = dcFieldKindToCompactTy(k);
          if (ty) fields.push({ name: fn, ty });
          else fields.push({ name: fn });
        }
      }
      return { name, fields };
    });
    return JSON.stringify({ metadata: compact });
  } catch {
    return rawText;
  }
}

function pickDcMetadataArray(parsed: unknown): unknown[] | null {
  if (Array.isArray(parsed)) return parsed;
  if (!parsed || typeof parsed !== "object") return null;
  const obj = parsed as Record<string, unknown>;
  if (Array.isArray(obj.metadata)) return obj.metadata;
  if (Array.isArray(obj.objects)) return obj.objects;
  if (Array.isArray(obj.items)) return obj.items;
  return null;
}

export const MCP_TOOL_SEP = TOOL_SEP;
