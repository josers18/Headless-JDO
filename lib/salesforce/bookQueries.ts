import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { MCP_URLS } from "@/lib/mcp/urls";
import { observeBackend } from "@/lib/serverActivity";
import { ensureFreshToken } from "./token";
import { runtimeGrant, RuntimeAccessError } from "./runtimeGrant";

import { selectedPortfolio } from "./portfolioOwner";

export async function bookQueries(build: (user: string) => string[]) {
  const banker = await ensureFreshToken();
  if (!banker?.user_id || !/^005\w{12}(?:\w{3})?$/.test(banker.user_id))
    throw new RuntimeAccessError(401, "Sign in to read your book.");
  const queries = build((await selectedPortfolio(banker.user_id))?.id ?? banker.user_id);
  const grant = await runtimeGrant(banker).catch(() => null);
  const client = new Client({name:"Horizon", version:"1"});
  const server = grant ? "Salesforce REST" : "salesforce_crm";
  let tool = "SOQL", key = "";
  try {
    if (!grant) {
      await client.connect(new StreamableHTTPClientTransport(new URL(MCP_URLS.salesforce_crm), {
        requestInit:{headers:{Authorization:"Bearer " + banker.access_token}, signal:AbortSignal.timeout(18000)}
      }));
      const match = (await client.listTools()).tools.find(t => /soql/i.test(t.name) && Object.keys(t.inputSchema.properties ?? {}).some(k => /^(query|q|soql)$/i.test(k)));
      if (!match) throw Error("CRM query tool unavailable");
      tool = match.name;
      key = Object.keys(match.inputSchema.properties!).find(k => /^(query|q|soql)$/i.test(k))!;
    }
    return await Promise.all(queries.map(async soql => {
      const start = Date.now();
      try {
        const records = await observeBackend(server,tool,{soql},async () => {
          let body;
          if (grant) {
            const url = new URL("/services/data/v68.0/query",grant.instance);
            url.searchParams.set("q",soql);
            const r = await fetch(url,{headers:{Authorization:"Bearer "+grant.bearer},cache:"no-store",signal:AbortSignal.timeout(15000)});
            if (!r.ok) throw Error("Salesforce read failed");
            body = await r.json();
          } else {
            const r = await client.callTool({name:tool,arguments:{[key]:soql}});
            if (r.isError) throw Error("CRM query failed");
            const blocks = Array.isArray(r.content) ? r.content : [];
            body = r.structuredContent ?? JSON.parse(blocks.find(b => b.type === "text")?.text ?? "null");
          }
          const rows = Array.isArray(body) ? body : body?.records ?? body?.result?.records ?? body?.rows;
          if (!Array.isArray(rows)) throw Error("Unexpected CRM response");
          return rows;
        });
        return {records,call:{server,tool,soql,durationMs:Date.now()-start,rows:records.length,status:"ok" as const}};
      } catch {
        return {records:[],call:{server,tool,soql,durationMs:Date.now()-start,rows:0,status:"error" as const}};
      }
    }));
  } finally { if (!grant) await client.close().catch(()=>{}); }
}
