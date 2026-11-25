import { bookQueries } from "@/lib/salesforce/bookQueries";
import { RuntimeAccessError } from "@/lib/salesforce/runtimeGrant";

export async function GET(){
  try {
    const reads=await bookQueries(user=>{
      const tasks=" FROM Task WHERE IsClosed=false AND OwnerId='"+user+"'";
      return ["SELECT COUNT(Id) total"+tasks+" AND ActivityDate<TODAY","SELECT COUNT(Id) total"+tasks,
        "SELECT Subject,StartDateTime FROM Event WHERE OwnerId='"+user+"' AND StartDateTime>= "+new Date().toISOString().replace(/\.\d{3}Z$/,"Z")+" ORDER BY StartDateTime LIMIT 1"];
    });
    return Response.json({overdue:reads[0]?.records[0]?.total,open:reads[1]?.records[0]?.total,meeting:reads[2]?.records[0],calls:reads.map(r=>r.call)},{headers:{"Cache-Control":"private,no-store"}});
  }catch(e){return Response.json({error:"Book overview unavailable."},{status:e instanceof RuntimeAccessError?e.status:502});}
}
