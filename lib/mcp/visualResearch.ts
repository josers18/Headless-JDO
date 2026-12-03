import { MCP_URLS } from "./urls";
// The production route and local design host share this read-only operation list.
export function researchOperation(op: string, id: string, question: string, query?: Record<string, unknown>) {
  if(op==='widget-query' && query && typeof query==='object' && !Array.isArray(query) && JSON.stringify(query).length<=150000){
    return {url:MCP_URLS.tableau_next,name:'run_semantic_query',args:query};
  }
  if (op==='assets') return {url:MCP_URLS.tableau_next,name:'list_visualizations',args:{limit:25}};
  if (op==='dashboards') return {url:MCP_URLS.crm_analytics,name:'list_dashboards',args:{pageSize:25}};
  if (op==='datasets') return {url:MCP_URLS.crm_analytics,name:'list_datasets',args:{pageSize:25}};
  if (op==='models') return {url:MCP_URLS.tableau_next,name:'list_semantic_models',args:{limit:100}};
  if (!/^[A-Za-z0-9_]{1,120}$/.test(id)) throw Error('Select a valid asset.');
  if (op==='dashboard' && /^0FK[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/i.test(id))
    return {url:MCP_URLS.crm_analytics,name:'get_dashboard',args:{dashboardIdOrApiName:id}};
  if ((op==='dataset-fields' || op==='dataset-breakdown') && datasetId.test(id))
    return {url:MCP_URLS.crm_analytics,name:'get_dataset',args:{datasetIdOrApiName:id}};
  if (op==='visual') return {url:MCP_URLS.tableau_next,name:'get_visualization',args:{visualizationIdOrApiName:id,minorVersion:-1,htmlEncode:false}};
  if (op==='question' && question.trim() && question.length<=1200) return {url:MCP_URLS.tableau_next,name:'analyze_data',args:{targetEntityType:'sdm',targetEntityIdOrApiName:id,utterance:question.trim()}};
  throw Error('Unsupported research request.');
}

type Read = (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
const datasetId = /^0Fb[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/;
const versionId = /^0Fc[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/;
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function decodeResearchResult(result: unknown) {
  if (!record(result)) throw Error("Missing analytics response.");
  const text = Array.isArray(result.content) && result.content.find(block => block?.type === "text")?.text;
  let body = text ? JSON.parse(text) : result.structuredContent;
  if (record(body) && typeof body.defaultExc === "string") body = JSON.parse(body.defaultExc);
  if (!record(body)) throw Error("Missing analytics result.");
  return body;
}

export async function datasetDrilldown(read: Read, id: string, field?: string) {
  if (!datasetId.test(id)) throw Error("Select a dataset.");
  const dataset = await read("get_dataset", {datasetIdOrApiName:id});
  const version = dataset.currentVersionId;
  if (dataset.id !== id || typeof version !== "string" || !versionId.test(version))
    throw Error("The dataset has no accessible current version.");
  const metadata = await read("get_xmd", {datasetIdOrApiName:id, versionId:version, xmdType:"main"});
  const dimensions = (Array.isArray(metadata.dimensions) ? metadata.dimensions : [])
    .filter((d): d is {field:string; label?:string} => record(d) && typeof d.field === "string" &&
      /^[a-zA-Z_][a-zA-Z0-9_.]{0,159}$/.test(d.field))
    .map(d => ({field:d.field, label:typeof d.label === "string" ? d.label : d.field}));
  const context = {dataset: dataset.label ?? dataset.name, version, refreshed:dataset.dataRefreshDate, dimensions};
  if (field === undefined) return context;
  if (field && !dimensions.some(d => d.field === field)) throw Error("Select a current dataset dimension.");
  const steps = field ? [
    `q = group q by '${field}';`,
    `q = foreach q generate '${field}' as 'Category', count() as 'RecordCount';`,
    "q = order q by 'RecordCount' desc;", "q = limit q 10;"
  ] : ["q = group q by all;", "q = foreach q generate count() as 'RecordCount';", "q = limit q 1;"];
  const query = [`q = load "${id}/${version}";`, ...steps].join("\n");
  const response = await read("execute_query",{query});
  if (!record(response.results) || !Array.isArray(response.results.records))
    throw Error("Missing CRM Analytics rows.");
  return {...context, rows:response.results.records, columns:field ? ["Category","RecordCount"] : ["RecordCount"]};
}
