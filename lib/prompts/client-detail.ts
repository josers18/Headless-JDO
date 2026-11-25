export interface ClientDetailArgs {
  clientId: string;
  clientName?: string;
  bankerUserId: string;
}

function sq(s: string): string {
  return s.replace(/'/g, "''");
}

function isLikelySalesforceUserId(id: string): boolean {
  const clean = id.replace(/[^0-9a-zA-Z]/g, "");
  if (clean.length !== 15 && clean.length !== 18) return false;
  return clean.slice(0, 3) === "005";
}

/**
 * Client Detail prompt — a streaming 360° view triggered by clicking a row
 * in the Priority Queue. We deliberately lean on all three Salesforce MCPs
 * so the banker sees a coherent picture: the business record, behavioral
 * signals, and the KPI context in one glance.
 */
export function clientDetailPrompt(a: ClientDetailArgs): string {
  const cid = sq(a.clientId.trim());
  const bid = sq(a.bankerUserId.trim());
  const nameHint = a.clientName
    ? ` The client's display name is "${a.clientName}".`
    : "";
  const bankerStep = isLikelySalesforceUserId(a.bankerUserId)
    ? `0. salesforce_crm.soqlQuery: SELECT Id, Name FROM User WHERE Id = '${bid}' LIMIT 1`
    : "0. (Skip banker User lookup — no valid User Id.)";
  return `Produce a 360° snapshot of Account '${cid}' for the authenticated banker.${nameHint}
Use this User Id only inside SOQL filters, never in human-readable JSON fields: '${bid}'.

Plan — emit ALL tool_calls below IN PARALLEL on iteration 1, then synthesize the JSON. Do NOT add follow-up tool calls; do NOT retry on errors. The browser caches successful sheets per session, so first open is paid once and reopens are instant — depth on first open matters.

${bankerStep}
1. If account_snapshot__getAccountSnapshot is available, call it with the Account Id and use the returned account details. Otherwise use salesforce_crm.soqlQuery: SELECT Id, Name, Industry, AnnualRevenue, Type, LastActivityDate, OwnerId, Owner.Name FROM Account WHERE Id = '${cid}' LIMIT 1
2. salesforce_crm.soqlQuery: SELECT Id, Name, StageName, Amount, CloseDate, Probability, LastActivityDate FROM Opportunity WHERE AccountId = '${cid}' AND IsClosed = false ORDER BY CloseDate ASC LIMIT 5
3. salesforce_crm.soqlQuery: SELECT Id, Subject, Status, ActivityDate, Priority, WhoId, Who.Name FROM Task WHERE AccountId = '${cid}' AND CreatedDate = LAST_N_DAYS:60 ORDER BY ActivityDate DESC NULLS LAST LIMIT 5
4. salesforce_crm.soqlQuery: SELECT Id, Subject, Status, Priority, CreatedDate FROM Case WHERE AccountId = '${cid}' AND IsClosed = false ORDER BY CreatedDate DESC LIMIT 5
5. Include a Data 360 transaction or life event only if an accessible source explicitly links it to this Salesforce account. If no verified relationship key is present, omit the signal. Never substitute transactions from other accounts.
6. Include a deposit or AUM KPI only when an account-scoped snapshot or verified account-filtered metric supplies its value. Omit unavailable values. Never attribute a book-wide Tableau total to an individual client.

Return JSON ONLY (no prose, no fences):
{
  "client_id": "${a.clientId}",
  "name": "<resolved name>",
  "summary": "<= 2 sentences, lead with the insight; use Owner.Name from step 1 for the relationship owner and the banker's Name from step 0 when you mention them — never paste raw User Ids (005…) in summary text",
  "profile": {
    "segment": "<string or null>",
    "relationship_since": "<yyyy-mm-dd or null>",
    "total_aum": "<string or null>"
  },
  "opportunities": [ { "id": "...", "name": "...", "stage": "...", "amount": "...", "close_date": "..." } ],
  "tasks": [ { "id": "...", "subject": "...", "status": "...", "due_date": "..." } ],
  "cases": [ { "id": "...", "subject": "...", "status": "...", "priority": "..." } ],
  "signals": [ { "kind": "transaction"|"engagement"|"life_event"|"risk"|"kpi", "summary": "...", "severity": "low"|"med"|"high", "source": "data_360"|"tableau_next"|"salesforce_crm" } ],
  "kpis": [ { "label": "...", "value": "...", "delta": "...", "direction": "up"|"down"|"flat" } ],
  "recommended_actions": [ { "kind": "task"|"email"|"update"|"call", "title": "...", "rationale": "..." } ]
}

Keep arrays short (≤ 5 entries each). If a data source returns nothing, emit an empty array for that field — do not fabricate.`;
}
