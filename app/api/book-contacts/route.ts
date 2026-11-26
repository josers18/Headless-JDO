import { bookQueries } from "@/lib/salesforce/bookQueries";
import { RuntimeAccessError } from "@/lib/salesforce/runtimeGrant";
export async function GET(req:Request) {
  const id=new URL(req.url).searchParams.get("id") ?? "";
  if (!/^(001|003)[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(id)) return Response.json({error:"Invalid relationship."},{status:400});
  try {
    const [read]=await bookQueries(()=>["SELECT Id, Name, Title FROM Contact WHERE "+(id.startsWith("001")?"AccountId":"Id")+"='"+id+"' ORDER BY Name LIMIT 25"]);
    if(!read || read.call.status==="error") throw Error("Unavailable");
    return Response.json({contacts:read.records,call:read.call},{headers:{"Cache-Control":"private,no-store"}});
  } catch(e) {return Response.json({error:"Contacts unavailable."},{status:e instanceof RuntimeAccessError?e.status:502});}
}
