import { randomUUID } from "node:crypto";
import type { AskDataAgentEvent } from "@/lib/inference/askDataAgent";
import type { FirstPartyDcSession } from "@/lib/mcp/firstPartyDataCloud";
import { userIdPattern } from "@/lib/salesforce/portfolioOwner";

export function isQuarterlyEngagementQuestion(question: string) {
  return /^(?:show me|which|list|find) (?:the )?(?:clients|accounts) (?:with|have|had|showing) declining engagement this quarter[?.!]?$/i.test(question.trim());
}

export async function* compareEngagement(mcp: FirstPartyDcSession, owner: string, today = new Date()): AsyncGenerator<AskDataAgentEvent> {
  if (!userIdPattern.test(owner)) throw Error("Select a portfolio to compare client engagement.");
  const year = today.getUTCFullYear();
  const month = 3 * Math.floor(today.getUTCMonth() / 3);
  const start = Date.UTC(year, month, 1);
  const prior = Date.UTC(year, month - 3, 1);
  const end = Date.UTC(year, today.getUTCMonth(), today.getUTCDate() + 1);
  const priorEnd = Math.min(start, prior + end - start);
  const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const periods = `${date(start)} through ${date(end - 1)} versus ${date(prior)} through ${date(priorEnd - 1)}`;
  const sql = `WITH counts AS (
    SELECT a."Id__c", a."Name__c" AS client,
      COUNT(DISTINCT CASE WHEN i."CreatedDate__c" >= DATE '${date(start)}' THEN i."Id__c" END) AS recent,
      COUNT(DISTINCT CASE WHEN i."CreatedDate__c" < DATE '${date(start)}' THEN i."Id__c" END) AS prior
    FROM "InteractionSummary_Home__dll" i
    JOIN "Account_Home__dll" a ON a."Id__c" = i."AccountId__c"
    WHERE a."OwnerId__c" = '${owner}'
      AND ((i."CreatedDate__c" >= DATE '${date(start)}' AND i."CreatedDate__c" < DATE '${date(end)}')
        OR (i."CreatedDate__c" >= DATE '${date(prior)}' AND i."CreatedDate__c" < DATE '${date(priorEnd)}'))
    GROUP BY a."Id__c", a."Name__c"
  ) SELECT client, recent, prior FROM counts ORDER BY (prior - recent) DESC, client LIMIT 5`;
  const callId = randomUUID();
  const name = "post_dc_query_sql";
  const input = { dataspace: "default", sql };
  yield { type: "tool_call", name, callId, input };
  const result = await mcp.callTool(name, input);
  let rows: unknown;
  try { rows = JSON.parse(result.modelText).data; } catch { /* Hand off to schema discovery below. */ }
  const valid = !result.isError && Array.isArray(rows) && rows.every(r => Array.isArray(r) && r.length === 3 && r.slice(1).every(v => v !== null && Number.isFinite(Number(v))));
  yield { type: "tool_result", name, callId, isError: !valid, preview: result.textPreview };
  if (!valid || !Array.isArray(rows)) return;
  const declining = rows.filter(r => Number(r[2]) > Number(r[1]));
  const finding = declining.length
    ? "Largest declines in recorded client interactions:\n\n" + declining.map(([client, recent, previous]) =>
      `- ${String(client ?? "Unnamed account").replace(/[\r\n]/g," ")} — ${Number(previous).toLocaleString("en-US")} previously, ${Number(recent).toLocaleString("en-US")} this quarter.`
    ).join("\n")
    : rows.length ? "No clients in this portfolio had fewer recorded interactions over the comparison period."
      : "Data 360 has no recorded interaction summaries for this portfolio in either period, so there is insufficient activity to assess a decline.";
  const text = finding + "\n\nMeasured by interaction summaries logged per account, " + periods + " (UTC).";
  yield {type:"token",text};
  yield {type:"turn_complete",text,contentBlocks:[
    {type:"tool_use",id:callId,name,input},
    {type:"tool_result",tool_use_id:callId,is_error:false,content:result.modelText},
    {type:"text",text}
  ]};
}
