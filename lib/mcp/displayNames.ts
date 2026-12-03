import { formatToolLeafForDisplay } from "@/lib/utils";
import type { JDO_MCP } from "./urls";

const servers = {
  "platform.headless-360": "Headless360 (H360) MCP Server",
  "platform.salesforce-api-context": "Salesforce API Context",
  "analytics.crma-beta": "CRM Analytics Beta",
  "platform.content-readonly": "Content Read Only",
  "analytics.tableau-next-pilot": "Tableau Next Beta",
  "platform.metadata-experts": "Metadata Experts",
  "data.data-cloud-queries": "Data Cloud SQL",
  "data.data360": "Data 360",
  "platform.content-write": "Content Write",
  "platform.sobject-all": "SObject All",
  "platform.sobject-reads": "SObject Reads",
} satisfies Record<keyof typeof JDO_MCP, string>;

const labels: Record<string,string> = {
  ...servers, salesforce_crm:"Salesforce CRM", data_360:"Data 360", tableau_next:"Tableau Next",
  crm_analytics:"CRM Analytics", heroku_toolkit:"Heroku Toolkit", search_agent:"Search Agent",
};

export function mcpServerName(id:string) {
  return Object.hasOwn(labels,id) ? labels[id] : id;
}

const words: Record<string,string> = {soql:"SOQL",sql:"SQL",dc:"Data Cloud",sobject:"SObject",api:"API",readonly:"Read Only"};
export function mcpToolName(id:string) {
  return formatToolLeafForDisplay(id.split("__").at(-1) || id)
    .replace(/([a-z0-9])([A-Z])/g,"$1 $2").replace(/[_-]+/g," ")
    .replace(/\b[a-zA-Z]+\b/g,word=>words[word.toLowerCase()] ?? word[0]!.toUpperCase()+word.slice(1));
}
