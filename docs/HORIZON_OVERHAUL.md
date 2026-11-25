# Horizon overhaul

## Product direction

Bedrock · OpenAI, Coworker · Search Agent, and Agentforce Models API run the same Horizon application. The runtime selector chooses the execution backend for Today, Ask My Data, Analyze, meeting prep, and draft review. The banker keeps the current page, selected client, working draft, and composer when switching. Models API adds a model picker. Each adapter supplies the same view contracts, reports its available evidence, and keeps remote sessions and execution receipts scoped to the banker and runtime. Switching never submits a draft or reruns an action.

The [interactive design mock](design/horizon.html) shows this experience with sample records. The current live-code branch still has separate Salesforce conversation screens. Bringing those adapters behind the shared surfaces is implementation work after design review.

## What the org exposes

Read-only Salesforce API v68 discovery on November 25, 2026 found five custom `McpServerDefinition` records. The counts below come from their child `McpServerToolDefinition` records. Horizon currently connects to the three standard CRM, Data 360, and Tableau Next endpoints. Exposure through the banker’s OAuth session requires a separate `tools/list` check. The Connect registry request returned HTTP 404. Tooling API queries against `McpServerAccess` independently identified 14 active standard server access records and one active custom server.

| Custom definition | Configured tools | First application use |
|---|---:|---|
| AFD360Demo (active) | 4 | Use `getAccountSnapshot` for meeting prep or the client sheet. Evaluate `getLeadSnapshot` and `getOpportunitySnapshot` for follow-up questions. Route `createTask` through explicit draft approval. |
| FinsMCP (inactive) | 30 | Evaluate as an alternative bundle for CRM reads, record changes, Data 360 SQL, and Tableau. Compare returned fields, latency, and permissions before switching existing routes. |
| AnalyticsMCP (inactive) | 19 | Compare with the existing Tableau Next integration on a dashboard and a semantic-model question. |
| Data360MCP (inactive) | 2 | Compare metadata and SQL results against the existing Data 360 integration. |
| test (no access record) | 0 | No configured tools appeared in the query. |

| Active standard server labels | Proposed use |
|---|---|
| sobject-all, data-cloud-queries, tableau-next | Existing Horizon integrations. |
| crma-beta, tableau-next-pilot, data360 | Compare CRM Analytics datasets, pilot analytics features, and expanded Data 360 discovery against current coverage using the same portfolio question. |
| content-readonly, content-write | Salesforce documents Agentforce Vibes as the currently supported client for Content Read-Only. Defer direct Horizon integration until client support is verified. [Content server reference](https://developer.salesforce.com/docs/platform/hosted-mcp-servers/references/reference/content-readonly.html) |
| headless-360, metadata-grounding, metadata-experts, salesforce-api-context | Use discovery and schema information for specific requests and evaluate metadata tools in development. |
| agentforce-grid, sobject-mutations | Inventory tools and validate a concrete bulk-review or approved action scenario before exposing them. |

Salesforce’s catalog also documents SObject Reads. This org query did not return an active access record for it. Store server URLs, qualified names, input schemas, required permissions, and a representative result for each adopted capability. Reconcile aliases before offering overlapping tools to the model. [Standard servers](https://developer.salesforce.com/docs/platform/hosted-mcp-servers/guide/servers-reference.html) · [Activation](https://developer.salesforce.com/docs/platform/hosted-mcp-servers/guide/activate-mcp-servers.html)

## Three runtime paths

| Runtime | Implementation and proof |
|---|---|
| Bedrock · OpenAI | VDP’s live deployment uses `https://bedrock-runtime.us-east-1.amazonaws.com/openai` and `us.openai.gpt-5.6-terra`. Horizon now supports that endpoint in both inference clients. Today, Ask My Data, and Analyze share the model in Bedrock mode. The Chat Completions path applies VDP’s GPT-5 request rules for tool calls. Verify text, tool argument assembly, forced tool choice, JSON, cancellation, and usage before production cutover. VDP also has a Responses adapter for reasoning with tools. Evaluate it separately. [AWS endpoint reference](https://docs.aws.amazon.com/bedrock/latest/userguide/endpoints.html) |
| Coworker | Search Agent (`SearchAgent`, active v1). Horizon uses Salesforce Agent API sessions as the signed-in banker. AFD360 Utilities documents successful searches against this agent and action-dependent differences from Lightning. Start with retrieval and meeting prep. Add streamed tool and confirmation chunks after validating payloads. [Agent API](https://developer.salesforce.com/docs/ai/agentforce/guide/agent-api-examples.html) |
| Agentforce Models API | Discover models from the AFD360 configured-models endpoint, filter to enabled, shown chat configurations and validate the selection on the server. The org returned 77 configurations, including 59 enabled and shown, plus 18 rerouted. Send chat history directly to the selected model’s `chat-generations` endpoint. The morning brief supplies the banker’s upcoming meetings, open tasks, and opportunities as structured context, following the React-Headless generation pattern. Freeform turns retain the conversation history. Reuse its probe-versus-fallback distinction when reporting availability. [Models API](https://developer.salesforce.com/docs/ai/agentforce/guide/access-models-api-with-rest.html) |

### Local configuration

Set `INFERENCE_PROVIDER=bedrock` and supply Horizon’s `BEDROCK_API_KEY` to use VDP’s endpoint and model. The example env includes both nonsecret values. The legacy path remains available for rollback. Production configuration and billing credentials are deployment choices.

For the two Salesforce modes, configure a JWT-enabled External Client App with authorization code + PKCE, a callback at `<Horizon origin>/api/agent/callback`, and the scopes `api chatbot_api sfap_api`. Set `SF_AGENT_CLIENT_ID`, `SF_AGENT_CLIENT_SECRET`, and the org’s My Domain as `SF_AGENT_LOGIN_URL`. Set `SF_COWORKER_AGENT_ID=0Xxam000000thvZCAQ` in this org. Redis stores the short-lived delegated token and conversation state per banker login. Select **Connect Salesforce** in the workspace to authorize. The original MCP sign-in remains independent. [Salesforce authentication](https://developer.salesforce.com/docs/ai/agentforce/guide/models-api-authentication.html)

For the client sheet, enable `SF_ACCOUNT_SNAPSHOT_ENABLED=true` after validating the banker can discover AFD360Demo. Only `getAccountSnapshot` is exposed there. `SF_CRM_ANALYTICS_ENABLED=true` adds the CRM Analytics server to the Today Ask bar. This connection is scoped to explicit questions. The locally captured smoke token returned HTTP 401 during discovery.

## Observatory section placement

The [interactive Observatory mock](design/horizon.html) uses one shared workspace across the three simulated runtimes. The [gap analysis](HORIZON_OBSERVATORY_GAP_ANALYSIS.md) records the signed-in screens and source findings behind the design.

| Workspace | What to try |
|---|---|
| Today | Compare Jordan’s job change with Harbor Mill’s renewal. Inspect overdue tasks, snooze the reminder, review a signal, open a client’s prep or prepare the queue. Inspect the portfolio denominator and review-stage opportunities. |
| Client and draft drawers | Follow a signal into its account snapshot, inspect the prep sources, and edit a call script, email or task. Switch runtimes inside the drawer. Preview confirmed, failed and unconfirmed outcomes. Check an existing receipt after an unconfirmed submission. |
| Ask My Data | Reopen a sample investigation, inspect the supporting records or query, and ask a follow-up. Create, rename or delete a sample thread. |
| Analyze | Search three sample semantic models. Open a metric, switch chart and table, inspect supporting rows and ask a follow-up. The separate AI model selector appears when Agentforce Models API is active. |
| Shared controls | Change the runtime, review a turn’s provenance, inspect session activity, toggle the theme or preview unavailable snapshot access from banker preferences. The voice input control inserts a sample dictation. |

The mock uses local fixtures, sample model catalogs and simulated receipts. It holds changes for the lifetime of the open page. [Desktop preview](design/horizon-desktop.png) · [Phone preview](design/horizon-mobile.png)

## Current review build

[Horizon live visual research](http://127.0.0.1:4391/#visual-research) runs locally with `node scripts/preview-horizon.mjs`. Ask My Data in the Next.js application also includes Visual research alongside its existing threads and composer. The local preview’s visual panel explicitly uses the AFD360 service connection to the matched org; the Next.js endpoint uses the signed-in banker. See the [MCP verification report](HORIZON_MCP_VERIFICATION.md) for endpoint results, the active visualization agent and rollout boundaries.

Every preview client opens a common 360-degree profile, including missing-data states, related record details, prep, rationale, draft review, and a module execution-trail example. In production, profile data must come from the per-record stream and trails must come from actual MCP events.

The preview initially opens in Observatory dark. Horizon preferences include Observatory light, all 43 entries currently in the Horizon palette registry, individual enablement, saved selection, and customer themes. Customer branding reads a public favicon and its colors, uses a browser-readable website theme color when available, and allows adjustment of the accent, page, surface and text. A custom theme can follow a specific customer profile. These preview preferences are stored in the current browser.

## Delivery sequence

1. Capture current responses and screenshots for a brief, meeting prep, life-event search, chart follow-up, and draft review. Record source, time to first text, completion time, and available usage metrics.
2. Prove one read-only conversation per runtime. For Bedrock, include a real MCP tool round trip. For Models API, switch between two catalog models and verify that each receives its own history. For Coworker, establish identity, continue the same Agent API session, and close it. Verify isolation using two users and switching runtimes mid-conversation.
3. Prototype Today’s desktop and phone layouts with the existing data contract. Test the banker scenario above before remapping the remaining sections.
4. Integrate the first verified snapshot tool in client prep, comparing its output with the current CRM path for the same record. Add additional servers only against named banker workflows. Log tool availability separately from empty business results.
5. Roll out runtime switching and Today behind independent release controls. Exercise Ask threads, Analyze charts, approvals, source trails, and session usage across changes. Retire Heroku inference dependencies after all inference tiers pass live smoke tests and the rollback path is verified.
