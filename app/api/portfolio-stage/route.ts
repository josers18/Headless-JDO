import { bookQueries } from "@/lib/salesforce/bookQueries";
import { RuntimeAccessError } from "@/lib/salesforce/runtimeGrant";

export async function GET() {
  try {
    const results = await bookQueries(user => {
      const filter = " FROM Opportunity WHERE IsClosed=false AND Amount>0 AND OwnerId='" + user + "'";
      return [
        "SELECT StageName, SUM(Amount) total"+filter+" GROUP BY StageName ORDER BY SUM(Amount) DESC",
        "SELECT Id, Name, AccountId, Account.Name, Amount, FORMAT(Amount) displayAmount, StageName, CloseDate"+filter+" ORDER BY Amount DESC LIMIT 1",
        "SELECT Id, Name FROM Account WHERE OwnerId='"+user+"' ORDER BY Name LIMIT 8",
        "SELECT COUNT(Id) total FROM Account WHERE OwnerId='"+user+"'",
        "SELECT COUNT(Id) total FROM Task WHERE IsClosed=false AND OwnerId='"+user+"' AND Subject LIKE '%review%' AND ActivityDate<=TODAY",
        "SELECT StageName, COUNT(Id) quantity FROM Opportunity WHERE IsClosed=false AND OwnerId='"+user+"' GROUP BY StageName ORDER BY COUNT(Id) DESC, StageName",
      ];
    });
    return Response.json({stageCounts:results[5]!.records,stages:results[0]!.records,opportunity:results[1]!.records[0] ?? null,relationships:results[2]!.records,relationshipCount:results[3]?.records[0]?.total,reviewsDue:results[4]?.records[0]?.total,calls:results.map(r=>r.call)}, {headers:{"Cache-Control":"private, no-store"}});
  } catch (e) {
    return Response.json({error:"Portfolio unavailable."},{status:e instanceof RuntimeAccessError ? e.status : 502});
  }
}
