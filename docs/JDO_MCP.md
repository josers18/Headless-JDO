# JDO Salesforce MCP servers

Horizon showcases headless Salesforce. Route application data reads and approved changes through the appropriate org-hosted MCP server. Preserve the signed-in user's permissions and surface the tool actually called. Authentication, model generation and agent conversations have their own service protocols.

Each API name below resolves under `https://api.salesforce.com/platform/mcp/v1/` by replacing the first dot with a slash. The runtime catalog lives in `lib/mcp/urls.ts`.

| API name | Purpose from the JDO inventory |
| --- | --- |
| platform.headless-360 | Discover, Describe, Dispatch and Dispatch Read Only provide access to a growing Salesforce operation library. The running user's permissions and MCP client restrictions apply. |
| platform.salesforce-api-context | No description supplied. Discover available tools before use. |
| analytics.crma-beta | CRM Analytics beta. No description supplied. |
| platform.content-readonly | Search and access Salesforce CMS content, folders, workspaces and channels. |
| analytics.tableau-next-pilot | Tableau Next beta. Activation and use are subject to the applicable Salesforce beta, non-GA AI/provider and credit-consumption terms. |
| platform.metadata-experts | Generate supported Salesforce metadata with AI Skills and Salesforce business logic. |
| data.data-cloud-queries | Query unified customer data across connected sources. |
| data.data360 | No description supplied. Discover available tools before use. |
| platform.content-write | Create, edit and manage enhanced Salesforce CMS content, folders, workspaces and channels. |
| platform.sobject-all | Create, read, update and delete Salesforce records. Use for explicitly approved record changes. |
| platform.sobject-reads | Search and retrieve Salesforce records and relationships. |

## Horizon routing

| Application operation | JDO server and tool |
| --- | --- |
| Portfolio, signals, briefs, account relationships, call prep, “Why now?”, labels and owner selection | `platform.sobject-reads.soqlQuery` |
| Assigned record layout and configured model catalog | `platform.headless-360.dispatch_readonly` |
| Data 360 account enrichment, usage attribution and Ask My Data | `data.data-cloud-queries.post_dc_query_sql` and metadata tools |
| Semantic models, visualizations and Analyze | Read tools on `analytics.tableau-next-pilot` |
| CRM Analytics dashboards and datasets | `analytics.crma-beta.list_dashboards` and `list_datasets` |
| Approved Salesforce task creation | `platform.sobject-all.createSobjectRecord` |

SOQL and Data 360 SQL remain inputs to their MCP query tools. The application uses OAuth for identity, the Agent API for conversation sessions and the Models API for inference. Opening a Salesforce record or dashboard navigates the banker to Salesforce.
