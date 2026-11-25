// The production route and local design host share this read-only operation list.
export function researchOperation(op: string, id: string, question: string, query?: Record<string, unknown>) {
  const base='https://api.salesforce.com/platform/mcp/v1/';
  if(op==='widget-query' && query && typeof query==='object' && !Array.isArray(query) && JSON.stringify(query).length<=150000){
    return {url:base+'analytics/tableau-next-pilot',name:'run_semantic_query',args:query};
  }
  if (op==='assets') return {url:base+'analytics/tableau-next',name:'list_visualizations',args:{limit:25}};
  if (op==='datasets') return {url:base+'analytics/crma-beta',name:'list_datasets',args:{pageSize:25}};
  if (op==='models') return {url:base+'analytics/tableau-next',name:'list_semantic_models',args:{limit:100}};
  if (!/^[A-Za-z0-9_]{1,120}$/.test(id)) throw Error('Select a valid asset.');
  if (op==='visual') return {url:base+'analytics/tableau-next-pilot',name:'get_visualization',args:{visualizationIdOrApiName:id,minorVersion:-1,htmlEncode:false}};
  if (op==='question' && question.trim() && question.length<=1200) return {url:base+'analytics/tableau-next',name:'analyze_data',args:{targetEntityType:'sdm',targetEntityIdOrApiName:id,utterance:question.trim()}};
  throw Error('Unsupported research request.');
}
