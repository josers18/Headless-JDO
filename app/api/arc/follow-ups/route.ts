import { bookQueries } from "@/lib/salesforce/bookQueries";
import { RuntimeAccessError } from "@/lib/salesforce/runtimeGrant";

export async function GET() {
  try {
    const [result] = await bookQueries(user => [
      "SELECT Id,Subject,AccountId,Account.Name,ActivityDate FROM Task WHERE OwnerId='" + user +
      "' AND IsClosed=false AND ActivityDate<=TODAY ORDER BY ActivityDate DESC,Priority ASC,Id LIMIT 3",
    ]);
    if (result?.call.status !== "ok") throw Error("Task read failed");
    return Response.json({tasks:result.records.map(row=>({id:row.Id,title:row.Subject,clientId:row.AccountId,name:row.Account?.Name,due:row.ActivityDate})),call:result.call},
      {headers:{"Cache-Control":"private, no-store"}});
  } catch(error) {
    return Response.json({error:"Could not load Salesforce follow-ups."},{status:error instanceof RuntimeAccessError ? error.status : 502});
  }
}
