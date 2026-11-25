import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ensureFreshToken } from '@/lib/salesforce/token';
import { runtimeGrant, RuntimeAccessError } from "@/lib/salesforce/runtimeGrant";
import { observeBackend } from "@/lib/serverActivity";
import { researchOperation } from '@/lib/mcp/visualResearch';

export const dynamic='force-dynamic';
export async function POST(req: Request) {
  const token=await ensureFreshToken();
  if (!token) return Response.json({error:'Sign in to Horizon to use visual research.'},{status:401});
  let operation;
  try {
    const body=await req.json();
    if(body.op==="dashboards"){
      try {
        const {instance,bearer}=await runtimeGrant(token);
        const endpoint="/services/data/v68.0/wave/dashboards";
        const response=await observeBackend("CRM Analytics","List dashboards",{endpoint},()=>fetch(new URL(endpoint,instance),{headers:{Authorization:"Bearer "+bearer},cache:"no-store",signal:AbortSignal.timeout(15000)}));
        if(!response.ok) return Response.json({error:"Dashboard catalog unavailable."},{status:response.status});
        return Response.json({server:"CRM Analytics",tool:"List dashboards",result:{structuredContent:await response.json()}});
      } catch(e){return Response.json({error:"Dashboard catalog unavailable for this session."},{status:e instanceof RuntimeAccessError?e.status:502});}
    }
    operation=researchOperation(String(body.op),String(body.id??''),String(body.question??''),body.query);
  } catch {return Response.json({error:'Invalid research request.'},{status:400});}
  const client=new Client({name:'Horizon',version:'1'},{capabilities:{extensions:{'io.modelcontextprotocol/ui':{mimeTypes:['text/html;profile=mcp-app']}}}});
  try {
    const transport=new StreamableHTTPClientTransport(new URL(operation.url),{requestInit:{headers:{Authorization:'Bearer '+token.access_token},signal:AbortSignal.any([req.signal,AbortSignal.timeout(75000)])}});
    await client.connect(transport);
    const tools=await client.listTools();
    const tool=tools.tools.find(t=>t.name===operation.name);
    if (!tool || (operation.name==='run_semantic_query' && (tool._meta?.ui as {visibility?:string[]}|undefined)?.visibility?.includes('app')===false)) return Response.json({error:'This tool is unavailable to the signed-in banker.'},{status:403});
    const result=await client.callTool({name:operation.name,arguments:operation.args},undefined,{timeout:65000,signal:req.signal});
    const meta=tool._meta as {ui?:{resourceUri?:string};'ui/resourceUri'?:string}|undefined;
    const uri=meta?.ui?.resourceUri??meta?.['ui/resourceUri'];
    let html='';
    if (!result.isError && uri?.startsWith('ui://')) {
      try {const resource=await client.readResource({uri});
        const part=resource.contents.find(c=>c.mimeType?.startsWith('text/html;profile=mcp-app'));
        if (part && 'text' in part && typeof part.text==='string') html=part.text;
      } catch { /* The structured result can still be inspected. */ }
    }
    return Response.json({result,html,server:new URL(operation.url).pathname.split('/').pop(),tool:tool.name,args:operation.args},{headers:{'Cache-Control':'private, no-store'}});
  } catch {return Response.json({error:'Salesforce could not complete this read with the current banker session.'},{status:502});}
  finally {await client.close().catch(()=>{});}
}
