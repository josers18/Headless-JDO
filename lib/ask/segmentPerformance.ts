import { randomUUID } from "node:crypto";
import type { AskDataAgentEvent } from "@/lib/inference/askDataAgent";
import type { FirstPartyDcSession } from "@/lib/mcp/firstPartyDataCloud";
import { userIdPattern } from "@/lib/salesforce/portfolioOwner";

export function isSegmentPerformanceQuestion(question: string) {
  return /^(?:what(?:['’]s| is)|which is) (?:my|the) worst[- ]performing segment(?: and why)?[?.!]?$/i.test(question.trim());
}

type Segment = { name: string; won: number; closed: number };
const count = (value: number) => value.toLocaleString("en-US");
const rate = (won: number, total: number) =>
  (won / total).toLocaleString("en-US", { style: "percent", maximumFractionDigits: 1 });

export async function* compareSegments(mcp: FirstPartyDcSession, owner: string): AsyncGenerator<AskDataAgentEvent> {
  if (!userIdPattern.test(owner)) throw Error("Select a portfolio to compare its customer segments.");
  const name = "post_dc_query_sql";
  const callId = randomUUID();
  const input = { dataspace: "default", sql: `
    SELECT NULLIF(TRIM(a."FinServ_CustomerSegment_c__c"), '') AS segment,
      COUNT(DISTINCT CASE WHEN o."StageName__c" = 'Closed Won' THEN o."Id__c" END) AS wins,
      COUNT(DISTINCT o."Id__c") AS closed
    FROM "Opportunity__dll" o LEFT JOIN "Account_Home__dll" a ON a."Id__c" = o."AccountId__c"
    WHERE o."OwnerId__c" = '${owner}' AND o."StageName__c" IN ('Closed Won','Closed Lost')
    GROUP BY NULLIF(TRIM(a."FinServ_CustomerSegment_c__c"), '')` };
  yield { type: "tool_call", name, callId, input };
  const result = await mcp.callTool(name, input);
  let rows: unknown;
  try { rows = JSON.parse(result.modelText).data; } catch { /* Invalid responses are reported below. */ }
  const valid = !result.isError && Array.isArray(rows) && rows.every(row =>
    Array.isArray(row) && row.length === 3 && (row[0] === null || typeof row[0] === "string") &&
    row[1] != null && Number.isSafeInteger(Number(row[1])) && Number(row[1]) >= 0 &&
    Number.isSafeInteger(Number(row[2])) && Number(row[2]) > 0 && Number(row[1]) <= Number(row[2]));
  yield { type: "tool_result", name, callId, isError: !valid, preview: result.textPreview };
  let text = "Data 360 could not return the customer-segment comparison. Please retry.";
  if (valid && Array.isArray(rows)) {
    const totals = new Map<string, Segment>();
    let missing = 0, portfolioWon = 0, portfolioClosed = 0;
    for (const [label, won, closed] of rows) {
      const names = new Set<string>((label ?? "").split(";").map((part:string) => part.trim()).filter(Boolean));
      if (!names.size) { missing += Number(closed); continue; }
      portfolioWon += Number(won);
      portfolioClosed += Number(closed);
      for (const name of names) {
        const segment = totals.get(name) ?? { name, won: 0, closed: 0 };
        segment.won += Number(won);
        segment.closed += Number(closed);
        totals.set(name, segment);
      }
    }
    const segments = Array.from(totals.values());
    segments.sort((a,b) => a.won / a.closed - b.won / b.closed || a.name.localeCompare(b.name));
    const first = segments[0];
    if (!first) text = "There are no closed opportunities with a customer segment to rank in this portfolio.";
    else {
      const lowest = segments.filter(s => s.won * first.closed === first.won * s.closed);
      text = segments.length === 1 ? "Only one customer segment has closed deals, so a ranking is unavailable."
        : lowest.length === 1 ? `**${first.name}** has the lowest win rate at **${rate(first.won, first.closed)}**.`
        : `**${lowest.map(s => s.name).join(", ")}** tie for the lowest win rate at **${rate(first.won, first.closed)}**.`;
      text += "\n\n" + lowest.map(s => `- ${s.name}: ${count(s.won)} won and ${count(s.closed - s.won)} lost out of ${count(s.closed)} closed opportunities.`).join("\n");
      if (segments.length > 1) text += "\n\nAcross all named segments, the win rate is " +
        rate(portfolioWon, portfolioClosed) + ".";
    }
    text += "\n\nMeasured by closed-opportunity win rate across all recorded close dates in your portfolio.";
    if (missing) text += ` ${count(missing)} closed opportunities have no customer segment and are excluded.`;
  }
  if (!valid) yield { type:"error",message:text };
  yield {type:"token",text};
  yield {type:"turn_complete",text,contentBlocks:[
    {type:"tool_use",id:callId,name,input},
    {type:"tool_result",tool_use_id:callId,is_error:!valid,content:result.modelText},
    {type:"text",text}
  ]};
}
