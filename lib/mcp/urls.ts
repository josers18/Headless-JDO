// JDO's Salesforce-hosted servers. Select by operation and user permissions.
const base = "https://api.salesforce.com/platform/mcp/v1";
export const JDO_MCP = {
  "platform.headless-360": base + "/platform/headless-360",
  "platform.salesforce-api-context": base + "/platform/salesforce-api-context",
  "analytics.crma-beta": base + "/analytics/crma-beta",
  "platform.content-readonly": base + "/platform/content-readonly",
  "analytics.tableau-next-pilot": base + "/analytics/tableau-next-pilot",
  "platform.metadata-experts": base + "/platform/metadata-experts",
  "data.data-cloud-queries": base + "/data/data-cloud-queries",
  "data.data360": base + "/data/data360",
  "platform.content-write": base + "/platform/content-write",
  "platform.sobject-all": base + "/platform/sobject-all",
  "platform.sobject-reads": base + "/platform/sobject-reads",
} as const;

export const MCP_URLS = {
  crm_analytics: JDO_MCP["analytics.crma-beta"],
  salesforce_crm: JDO_MCP["platform.sobject-reads"],
  data_360: JDO_MCP["data.data-cloud-queries"],
  tableau_next: JDO_MCP["analytics.tableau-next-pilot"],
} as const;

export function isTableauReadTool(name: string) {
  return /^(?:list_|get_)/.test(name) || ["analyze_data","run_semantic_query","run_query"].includes(name);
}

export function mcpServerForEndpoint(endpoint: string) {
  return Object.entries(JDO_MCP).find(([, url]) => url === endpoint)?.[0];
}
