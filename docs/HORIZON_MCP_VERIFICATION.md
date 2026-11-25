# Horizon MCP and visual research verification

Verified November 25, 2026 against Horizon’s configured Salesforce instance (CLI alias `jdo-gj9q5q`). Its Tooling API returned 15 active MCP access records. The AFD360 connection points to this same instance. Using that connection, 14 of 15 active endpoints returned a tool catalog; metadata grounding returned 404. The counts refer to tools listed, not distinct capabilities across servers. Horizon’s saved local smoke credential returned 401. The deployed browser session and the AFD360 service identity have different authorization contexts.

| Active server | Tools listed | Tools advertising UI | Fit for Horizon |
|---|---:|---:|---|
| analytics/crma-beta | 11 | 0 | Offer dataset discovery alongside Tableau. SAQL is a distinct query language and dataset permission boundary. |
| analytics/tableau-next | 30 | 1 | Keep governed analytical questions and semantic model discovery. analyze_data advertises a visual resource. |
| analytics/tableau-next-pilot | 140 | 7 | Use existing visualization retrieval and the widget’s semantic query. Keep dashboard and metric rendering as later extensions. |
| custom/AFD360Demo | 4 | 4 | Snapshot drill-through for relationships. The fourth tool creates a task and belongs behind draft approval. |
| data/data-cloud-queries | 2 | 0 | Retain the current Ask My Data SQL and metadata path for observations and life events. |
| data/data360 | 5 | 0 | Recipe and payload discovery for Data 360. Its general execute operation is too broad for automatic banker questions. |
| platform/agentforce-grid | 52 | 0 | Workbook scenarios for bulk portfolio review. Requires a separate workflow with write controls. |
| platform/content-readonly | 23 | 0 | Potential published-content retrieval, subject to client support and content access. |
| platform/content-write | 15 | 0 | Publishing workflow. Exclude from conversational research. |
| platform/headless-360 | 6 | 2 | Setup discovery and widget hosting. Evaluate display_widget for custom results. |
| platform/metadata-experts | 1 | 0 | Setup metadata actions. Outside the banker’s analytical workflow. |
| platform/metadata-grounding | HTTP 404 | — | Initialization returned 404 on the documented production URL despite the active access record. |
| platform/salesforce-api-context | 6 | 0 | Developer schema grounding for configuration and authoring. |
| platform/sobject-all | 11 | 0 | Keep record context and the existing approved-action path. |
| platform/sobject-mutations | 9 | 0 | Overlaps with CRM reads and writes already available through sobject-all. |

## Functional verification

- Standard Tableau returned semantic models and named visualization assets, including Amounts by Category on Financial Transactions. Analytics Agent answered an aggregate question using Transactions and returned answer, explanation, structured sources, and visualization metadata.
- Tableau pilot returned the working visualization bundle and its advertised HXL runtime. In Chromium, the widget drew labeled horizontal bars for merchant categories, including Grocery Stores and Supermarkets. The widget requested run_semantic_query. The Horizon host allows that single server-side query callback and reports tool errors.
- CRM Analytics returned dataset metadata, including a current version in the FINS Retail Banking Demo folder.
- The agent list identified Analytics and Visualization V2 (AnalyticsAgentConcierge) and Search Agent as active. The older Analytics and Visualization agent and AFD360 HXL Agent were inactive. Agent availability alone does not prove direct invocation through Horizon OAuth.
- Tool listing used read-only discovery for every active server. No mutations, publishing, bulk workbook operations or agent configuration changes were tested. Inactive custom access records were AnalyticsMCP, Data360MCP, and FinsMCP.

## Application behavior

The existing Ask My Data thread, SQL, follow-up and evidence paths remain in place. Its new Visual research panel has separate entries for governed Tableau questions, saved visualizations, and CRM Analytics dataset discovery. Visual research is on demand and does not persist widget contents into conversation history. Existing Analyze still offers native charts and tables.

The local browser preview at http://127.0.0.1:4391 uses the running AFD360 local connection for explicitly requested visual reads. Start it with `node scripts/preview-horizon.mjs`. The Next.js route instead requires a current Horizon banker session and calls Salesforce directly. It restricts server and operation choices, treats advertised resources as untrusted, serves results privately, and never passes the OAuth token to a widget. The separately themed standalone profile, draft and per-module trail examples are fixtures.

During rollout, bind client name links to verified CRM record IDs and the authenticated /api/client/[id] stream. Preserve object-specific record navigation, per-record action reviews and explicit empty or inaccessible sections. Render tool_use, tool_result, iteration_usage, and inference_meta from each module’s actual run. An unconfirmed action must be reconciled in Salesforce before another submission. The existing agent-based execution route now requires a successful CRM mutation result containing the reported Salesforce ID before it returns success. This is not a cross-retry idempotency implementation.

[Salesforce Tableau Next MCP reference](https://developer.salesforce.com/docs/platform/hosted-mcp-servers/references/reference/tableau-next.html) · [Metadata Grounding endpoint](https://developer.salesforce.com/docs/platform/hosted-mcp-servers/guide/metadata-grounding.html)
