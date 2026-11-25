import { workspaceConnection } from "@/lib/salesforce/workspaceRuntime";
import { RuntimeAccessError } from "@/lib/salesforce/runtimeGrant";
import { observeBackend } from "@/lib/serverActivity";

export async function GET() {
  try {
    const { user, instance, bearer } = await workspaceConnection();
    if (!/^005\w{12}(?:\w{3})?$/.test(user)) throw Error("Missing banker");
    const filter = " FROM Opportunity WHERE IsClosed=false AND Amount>0 AND OwnerId='" + user + "'";
    const calls: {soql:string;durationMs:number;rows:number}[] = [];
    async function query(soql: string) {
      const started=Date.now();
      const url = new URL("/services/data/v68.0/query", instance);
      url.searchParams.set("q", soql);
      const res = await observeBackend("Salesforce REST", "Portfolio stages", {soql}, () =>
        fetch(url,{headers:{Authorization:"Bearer "+bearer}, cache:"no-store",signal:AbortSignal.timeout(15000)}));
      if (!res.ok) throw Error("Portfolio query failed");
      const { records } = await res.json();
      calls.push({soql,durationMs:Date.now()-started,rows:records.length});
      return records;
    }
    const [stages, opportunities] = await Promise.all([
      query("SELECT StageName, SUM(Amount) total" + filter + " GROUP BY StageName ORDER BY SUM(Amount) DESC"),
      query("SELECT Id, Name, AccountId, Account.Name, Amount, FORMAT(Amount) displayAmount, StageName, CloseDate" + filter + " ORDER BY Amount DESC LIMIT 1"),
    ]);
    return Response.json({stages,calls, opportunity:opportunities[0] ?? null},{headers:{"Cache-Control":"private, no-store"}});
  } catch (error) {
    return Response.json({error:"Stage breakdown unavailable."},{status:error instanceof RuntimeAccessError ? error.status : 502});
  }
}
