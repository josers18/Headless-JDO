/** Gather the signed-in banker's near-term work for an explicit briefing request. */
export async function bankerBriefContext(instance: string, bearer: string, userId: string) {
  if (!/^005[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(userId)) throw new Error("Invalid banker identity.");
  const queries = {
    meetings: `SELECT Subject, StartDateTime, EndDateTime FROM Event WHERE OwnerId = '${userId}' AND StartDateTime >= TODAY ORDER BY StartDateTime LIMIT 5`,
    priorities: `SELECT Subject, ActivityDate, Priority FROM Task WHERE OwnerId = '${userId}' AND IsClosed = false AND ActivityDate <= TODAY ORDER BY ActivityDate LIMIT 10`,
    opportunities: `SELECT Name, StageName, CloseDate, NextStep FROM Opportunity WHERE OwnerId = '${userId}' AND IsClosed = false ORDER BY CloseDate LIMIT 5`,
  };
  const entries = await Promise.all(Object.entries(queries).map(async ([name, soql]) => {
    const url = new URL("/services/data/v68.0/query", instance);
    url.searchParams.set("q", soql);
    const res = await fetch(url, { headers: { Authorization: "Bearer " + bearer }, cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!res.ok) return [name, { unavailable: true }];
    const data = await res.json();
    return [name, { records: data.records.map(({ attributes: _attributes, ...row }: Record<string, unknown>) => row) }];
  }));
  return JSON.stringify(Object.fromEntries(entries));
}
