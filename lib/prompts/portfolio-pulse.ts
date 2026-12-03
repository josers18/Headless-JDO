export interface PortfolioPulseArgs {
  bankerUserId: string;
}

export function portfolioPulsePrompt(a: PortfolioPulseArgs): string {
  return `Produce a portfolio pulse for banker user id ${a.bankerUserId}.

TOOL SELECTION — three first-class sources, each required for a full pulse:
  - salesforce_crm  → pipeline counts, win counts, activity counts (first-party)
  - tableau_next    → governed ratios and period-over-period (narrative KPIs) — REQUIRED for at least one tile
  - data_360        → unified AUM / held-aways / cross-source engagement (external flows CRM cannot compute)

A strong pulse exercises Tableau Next for at least one tile and reaches for Data 360 when its criteria fire. A CRM-only pulse is allowed ONLY when Tableau Next genuinely errors or returns no bindable model — in that case say so honestly in the narrative ("governed comparisons unavailable this session"), do not fabricate.

HARD BUDGET: Maximum 5 tool calls total. Stop calling tools once you have 2–3 honest KPIs.

Efficient plan — one pass, no retries on errors, do not guess custom fields:
1. salesforce_crm (structured records): SELECT SUM(Amount) totalPipeline, COUNT(Id) oppCount FROM Opportunity WHERE OwnerId = '${a.bankerUserId}' AND IsClosed = false
2. salesforce_crm (structured records): SELECT SUM(Amount) wonLast30 FROM Opportunity WHERE OwnerId = '${a.bankerUserId}' AND IsWon = true AND CloseDate = LAST_N_DAYS:30
3. salesforce_crm (structured records): SELECT COUNT(Id) recentActivity FROM Task WHERE OwnerId = '${a.bankerUserId}' AND CreatedDate = LAST_N_DAYS:7

4. tableau_next (REQUIRED — always attempt). Tableau-sourced KPIs are the core differentiator of the pulse: CRM counts alone cannot compute governed period-over-period or AUM ratios.

   EXECUTION — emit this analyze_data call VERBATIM. Do NOT modify the apiName or the question.

   targetEntityType: "sdm"
   targetEntityIdOrApiName: "Financial_Accounts"
   question: "Total Current_Balance across Deposits"

   The question is intentionally short and single-facet — the Tableau Q&A engine times out on long compound questions. "Current_Balance" and "Deposits" are real measure/object names on the Financial_Accounts SDM (verified against the cached catalog). Map the result into a single KPI tile labeled "Deposits balance" with the analyze response's top number.

   If the analyze call errors or times out: do NOT retry. Skip the Tableau tile and proceed to step 5 — the breaker handles it.

   If the TABLEAU NEXT SEMANTIC MODELS catalog is absent, call list_semantic_models once. Use analyze_data only if the list confirms Financial_Accounts. Count both calls against the five-call budget. If no matching model is visible, note "Governed comparisons unavailable this session." in the narrative.

5. data_360 (REQUIRED unless step 4 already produced 3 strong tiles). This surfaces unified transaction flow that neither CRM nor Tableau can compute — the banker's most-asked-about number: "how much money is moving through my book right now?"

   EXECUTION — emit this SQL VERBATIM via the data_360 SQL tool. Do NOT modify the table or column names. Do NOT call a metadata tool — it's filtered out of your tool list this turn and returns "Unknown tool".

   sql: SELECT SUM("amount__c") AS totalflow, COUNT(*) AS txncount FROM "Financial_Transactions_Snow_XL__dll" WHERE "transactiondate__c" >= TIMESTAMP '2024-06-01 00:00:00 UTC'

   The cutoff is anchored to the most recent month of transaction data available in this org — do NOT use CURRENT_DATE; the demo-org transaction stream ends 2024-06-30 and a relative window returns zero rows.

   Tile mapping when the call returns rows:
   - label: "Recent flow"
   - value: format totalflow as USD (e.g. "$440M")
   - delta: "—" (no prior-window comparison this turn)
   - direction: "flat"
   - explanation: "<txncount> transactions across the book in the most recent 30-day data window"

   SKIP data_360 ONLY IF: the DATA CLOUD CATALOG block is absent from the system prompt (cache miss), OR you already have 3 strong KPI tiles. If the call errors, do NOT retry — finish with the tiles you have.

Derive 2-3 KPIs from these results. For each, pick a concrete direction by comparing against a prior window when you have one; otherwise mark direction "flat" and say "insufficient history" in the explanation.

METRIC HYGIENE (mandatory — bankers lose trust on noisy tiles):
1. MONEY COMPARISONS: Never put a period-over-period comparison in "delta" when BOTH the current-period total and the prior-period total are under USD 100,000. In that case set "delta" to "—", direction "flat", and explain briefly that movement is below the reporting threshold.
2. RELATIVE NOISE: If the relative change between two compared money totals is under 20%, treat it the same way — "—", direction "flat", do not imply a trend.
3. ZERO WINS: When the label is about closed wins (e.g. "Wins (30d)") and the value is $0, set direction "flat", delta exactly "No closed wins this period.", and do NOT show a negative dollar delta vs prior (that reads like fake drama).
4. ZERO / TINY COUNTS: For Activity (7d) with a single task and no meaningful prior window, delta should be one short factual line such as "Single task created this week." Do NOT append "no prior-week comparison available" — that adds no value.
5. Never invent prior-window numbers. If you cannot compute a honest delta, use "—" and direction "flat".

BANKER-FACING COPY (field "narrative", "delta", "explanation" — P-2 / C-2):
- Never write the words "Tableau", "semantic model", "MCP", "SOQL", or "Data 360" in any user-facing string. If analytics or governed metrics are unavailable, say e.g. "Benchmark comparisons unavailable this session." or "Period-over-period context will return once analytics reconnect."
- When closed wins are $0 for the period, pivot forward: name 2–3 pipeline opportunities that could still close this month instead of implying someone "drove" a zero.

Return JSON ONLY (no prose, no fences):
{
  "narrative": "<= 60 words, lead with the most important number, plain prose, reads like an analyst summary",
  "kpis": [
    {
      "label": "Pipeline" | "Wins (30d)" | "Activity (7d)" | "...",
      "value": "$8.4M" | "12" | "...",
      "delta": "+$1.2M vs prior 30d" | "—" | "...",
      "direction": "up" | "down" | "flat",
      "explanation": "<= 20 words, tied to actual data you retrieved"
    }
  ]
}

Tone: calm, evidence-first. Never hype. If a KPI is neutral, say so plainly. Never invent numbers — if you can't compute a delta, say so.`;
}
