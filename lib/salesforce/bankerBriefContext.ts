import { crmRows } from "@/lib/mcp/jdoOperations";
/** Gather the signed-in banker's near-term work for an explicit briefing request. */
export async function bankerBriefContext(token: string, userId: string) {
  if (!/^005[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(userId)) throw new Error("Invalid banker identity.");
  const queries = {
    meetings: `SELECT Subject, StartDateTime, EndDateTime FROM Event WHERE OwnerId = '${userId}' AND StartDateTime >= TODAY ORDER BY StartDateTime LIMIT 5`,
    priorities: `SELECT Subject, ActivityDate, Priority FROM Task WHERE OwnerId = '${userId}' AND IsClosed = false AND ActivityDate <= TODAY ORDER BY ActivityDate LIMIT 10`,
    opportunities: `SELECT Name, StageName, CloseDate, NextStep FROM Opportunity WHERE OwnerId = '${userId}' AND IsClosed = false ORDER BY CloseDate LIMIT 5`,
  };
  const entries = await Promise.all(Object.entries(queries).map(async ([name, soql]) => {
    try {
      const records = await crmRows(token,soql);
      return [name, {records:records.map(({attributes: _attributes,...row})=>row)}];
    } catch { return [name,{unavailable:true}]; }
  }));
  return JSON.stringify(Object.fromEntries(entries));
}
