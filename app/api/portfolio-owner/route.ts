import { NextResponse } from "next/server";
import { bookQueries } from "@/lib/salesforce/bookQueries";
import { ensureFreshToken } from "@/lib/salesforce/token";
import { encodePortfolio,portfolioCookie,selectedPortfolio,userIdPattern } from "@/lib/salesforce/portfolioOwner";

async function directory() {
  const [owners]=await bookQueries(()=>["SELECT OwnerId, COUNT(Id) accounts FROM Account GROUP BY OwnerId ORDER BY COUNT(Id) DESC LIMIT 2000"]);
  if(owners?.call.status!=="ok")throw Error("Could not load portfolio owners.");
  const counts=new Map<string,number>(owners.records.filter(r=>userIdPattern.test(r.OwnerId)).map(r=>[r.OwnerId,Number(r.accounts)]));
  if (!counts.size) return [];
  const ids=[...counts.keys()].map(id=>"'"+id+"'");
  const [users]=await bookQueries(()=>["SELECT Id, Name FROM User WHERE IsActive=true AND Id IN ("+ids.join(",")+") ORDER BY Name"]);
  if(users?.call.status!=="ok")throw Error("Could not load banker names.");
  return users.records.map(row=>({id:String(row.Id),name:String(row.Name),accounts:counts.get(row.Id)??0})).sort((a,b)=>b.accounts-a.accounts);
}
export async function GET() {
  const token=await ensureFreshToken();
  if(!token?.user_id)return new Response(null,{status:401});
  try{return NextResponse.json({owners:await directory(),selected:await selectedPortfolio(token.user_id),actor:token.user_id},{headers:{"Cache-Control":"private, no-store"}});}
  catch{return NextResponse.json({error:"Could not load Salesforce portfolios."},{status:502});}
}
export async function POST(req:Request) {
  const token=await ensureFreshToken();
  if(!token?.user_id)return new Response(null,{status:401});
  const data=await req.json().catch(()=>null);
  if(!data || (data.id!==null && !userIdPattern.test(data.id)))return new Response(null,{status:400});
  const res=NextResponse.json({ok:true});
  if(!data.id || data.id===token.user_id){res.cookies.delete(portfolioCookie);return res;}
  const owner=(await directory()).find(item=>item.id===data.id);
  if(!owner)return new Response(null,{status:404});
  res.cookies.set(portfolioCookie,encodePortfolio(token.user_id,owner),{path:"/",httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production"});
  return res;
}
