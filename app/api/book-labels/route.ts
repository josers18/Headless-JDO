import { bookQueries } from "@/lib/salesforce/bookQueries";
import { RuntimeAccessError } from "@/lib/salesforce/runtimeGrant";

const objects={ "001":"Account","003":"Contact","006":"Opportunity","00T":"Task","500":"Case" };
export async function GET(req:Request){
  const ids=[...new Set((new URL(req.url).searchParams.get("ids")??"").split(","))];
  if(ids.length>25||ids.some(id=>!/^\w{15}(?:\w{3})?$/.test(id)||!(id.slice(0,3) in objects)))return Response.json({error:"Invalid records."},{status:400});
  const queries=Object.entries(objects).flatMap(([prefix,obj])=>{
    const group=ids.filter(id=>id.startsWith(prefix));
    return group.length?["SELECT Id,"+(obj==="Case"||obj==="Task"?"Subject":"Name")+" FROM "+obj+" WHERE Id IN ("+group.map(id=>"'"+id+"'").join(",")+")"]:[];
  });
  try{
    const reads=await bookQueries(()=>queries);
    const labels = Object.fromEntries(reads.flatMap(r=>r.records.map(row=>[row.Id,row.Name??row.Subject])));
    return Response.json(new URL(req.url).searchParams.has("trace") ? {labels, calls: reads.map(r=>r.call)} : labels,{headers:{"Cache-Control":"private,no-store"}});
  }catch(e){return Response.json({},{status:e instanceof RuntimeAccessError?e.status:502});}
}
