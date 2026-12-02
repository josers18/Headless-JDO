import { crmRows, dataRows } from "@/lib/mcp/jdoOperations";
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
  return Promise.all([
    read("Data 360 account",async ()=>{
      const sql = `SELECT "ssot__Name__c" FROM "ssot__Account__dlm" WHERE "ssot__Id__c" IN ('${id}','${id.slice(0,15)}') LIMIT 1`;
      const rows = await dataRows(token.access_token,sql,signal);
      return rows.length ? [String(rows[0]?.[0] || "Matching account found")] : [];
    }),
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
