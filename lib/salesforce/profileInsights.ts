import { crmRows, dataRows, invoke } from "@/lib/mcp/jdoOperations";
import { readAccountGraph } from "./accountDataGraph";
import type { StoredToken } from "./token";

export interface ProfileSource {
  title: string;
  items: string[];
  error?: string;
}

export async function readProfileInsights(id: string, token: StoredToken, signal: AbortSignal) {
  if (!/^001[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(id)) throw Error("Invalid account ID");
  async function read(title: string, work: ()=>Promise<string[]>): Promise<ProfileSource> {
    try {
      const items = await work();
      return {title,items};
    } catch {
      return {title,items:[],error:signal.aborted ? "The lookup timed out." : "The source did not return a readable response."};
    }
  }
  // Data 360 can have broader visibility than CRM. Resolve the visible Account
  // and its canonical 18-character key with this banker's credential first.
  const [account] = await crmRows<{ Id: string }>(token.access_token,
    `SELECT Id FROM Account WHERE Id='${id}' LIMIT 1`, signal);
  if (!account) return [];
  return Promise.all([
    read("Data 360 account", async () => {
      const table = "ssot__Account__dlm";
      const meta = await invoke("data.data-cloud-queries", "get_dc_metadata", {
        dataspace: "default", entityType: "DataModelObject", entityName: table,
      }, token.access_token, signal) as { metadata?: Array<{ name: string; fields: Array<{name: string}> }> };
      const fields = new Set(meta.metadata?.find(dmo => dmo.name === table)?.fields.map(field => field.name));
      if (!fields.has("ssot__Id__c")) throw Error("Account identity field unavailable.");
      const selection = ([["ssot__Name__c","Account"], ["ssot__SourceSystemModifiedDateTime__c","Source updated"],
        ["FinServ_RelationshipStartDate_c__c","Relationship since"]] as const).filter(([name]) => fields.has(name));
      const columns = ["ssot__Id__c", ...selection.map(([name]) => name)].map(name => '"'+name+'"').join(",");
      const sql = `SELECT ${columns} FROM "${table}" WHERE "ssot__Id__c" IN ('${account.Id}','${account.Id.slice(0,15)}') LIMIT 1`;
      const [row] = await dataRows(token.access_token, sql, signal);
      if (!row) return [];
      const details = selection.flatMap(([,label], index) => row[index+1] == null ? [] : [label + ": " + String(row[index+1])]);
      return details.length ? details : ["Matching account found"];
    }),
    read("Data 360 account graph", () => readAccountGraph(token.access_token, account.Id, signal)),
    read("Recent completed activities",async ()=>{
      const q = "SELECT Subject,ActivityDate FROM Task WHERE AccountId='"+id+"' AND IsClosed=true ORDER BY ActivityDate DESC NULLS LAST LIMIT 3";
      const records = await crmRows<{Subject:string;ActivityDate:string|null}>(token.access_token,q,signal);
      return records.map(r=>[r.Subject,r.ActivityDate].filter(Boolean).join(" · "));
    }),
    read("Recent closed opportunities",async ()=>{
      const q = "SELECT Name,StageName,CloseDate FROM Opportunity WHERE AccountId='"+id+"' AND IsClosed=true ORDER BY CloseDate DESC LIMIT 3";
      const records = await crmRows<{Name:string;StageName:string;CloseDate:string}>(token.access_token,q,signal);
      return records.map(r=>[r.Name,r.StageName,r.CloseDate].filter(Boolean).join(" · "));
    }),
  ]);
}
