import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ensureFreshToken } from '@/lib/salesforce/token';
import { mcpServerForEndpoint } from "@/lib/mcp/urls";
import { observeMcpTool } from "@/lib/serverActivity";
import { researchOperation, datasetDrilldown, decodeResearchResult } from '@/lib/mcp/visualResearch';

export const dynamic='force-dynamic';
export async function POST(req: Request) {
  const token=await ensureFreshToken();
  if (!token) return Response.json({error:'Sign in to Horizon to use visual research.'},{status:401});
  let operation, op, id, field;
  try {
    const body=await req.json();
    op=String(body.op);
    id=String(body.id??'');
    field=String(body.field??'');
    operation=researchOperation(op,id,String(body.question??''),body.query);
  } catch {return Response.json({error:'Invalid research request.'},{status:400});}
  const client=new Client({name:'Horizon',version:'1'},{capabilities:{extensions:{'io.modelcontextprotocol/ui':{mimeTypes:['text/html;profile=mcp-app']}}}});
  try {
    const transport=new StreamableHTTPClientTransport(new URL(operation.url),{requestInit:{headers:{Authorization:'Bearer '+token.access_token},signal:AbortSignal.any([req.signal,AbortSignal.timeout(75000)])}});
    await client.connect(transport);
    const tools=await client.listTools();
    const tool=tools.tools.find(t=>t.name===operation.name);
    if (!tool || (operation.name==='run_semantic_query' && (tool._meta?.ui as {visibility?:string[]}|undefined)?.visibility?.includes('app')===false)) return Response.json({error:'This tool is unavailable to the signed-in banker.'},{status:403});
    const server=mcpServerForEndpoint(operation.url)!;
    if (op === 'dataset-fields' || op === 'dataset-breakdown') {
      let lastTool = tool.name;
      const data = await datasetDrilldown(async (name, args) => {
        if (!tools.tools.some(t => t.name === name)) throw Error('Tool unavailable.');
        lastTool = name;
        const result = await observeMcpTool(server, name, args, () =>
          client.callTool({name, arguments:args}, undefined, {signal:req.signal, timeout:65000}));
        if (result.isError) throw Error('Analytics read failed.');
        return decodeResearchResult(result);
      }, id, op === 'dataset-breakdown' ? field : undefined);
      return Response.json({result:{structuredContent:data},server,tool:lastTool}, {headers:{'Cache-Control':'private, no-store'}});
    }
    const result=await observeMcpTool(server,tool.name,operation.args,()=>client.callTool({name:operation.name,arguments:operation.args},undefined,{timeout:65000,signal:req.signal}));
    const meta=tool._meta as {ui?:{resourceUri?:string};'ui/resourceUri'?:string}|undefined;
    const uri=meta?.ui?.resourceUri??meta?.['ui/resourceUri'];
    let html='';
    if (!result.isError && uri?.startsWith('ui://')) {
      try {const resource=await client.readResource({uri});
        const part=resource.contents.find(c=>c.mimeType?.startsWith('text/html;profile=mcp-app'));
        if (part && 'text' in part && typeof part.text==='string') html=part.text;
      } catch { /* The structured result can still be inspected. */ }
    }
    return Response.json({result,html,server,tool:tool.name,args:operation.args},{headers:{'Cache-Control':'private, no-store'}});
  } catch {return Response.json({error:'Salesforce could not complete this read with the current banker session.'},{status:502});}
  finally {await client.close().catch(()=>{});}
}
