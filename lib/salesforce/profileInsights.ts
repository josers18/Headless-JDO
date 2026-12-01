import { observeBackend } from "@/lib/serverActivity";
import { runtimeGrant } from "./runtimeGrant";
import type { StoredToken } from "./token";

export interface ProfileSource {
  title: string;
  items: string[];
  error?: string;
}

export async function readProfileInsights(id: string, token: StoredToken, signal: AbortSignal) {
  if (!/^001[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(id)) throw Error("Invalid account ID");
  const {instance,bearer} = await runtimeGrant(token).catch(()=>({instance:token.instance_url,bearer:token.access_token}));
  async function read(title: string, source: string, work: (request: (path: string, sql?: string)=>Promise<Response>)=>Promise<string[]>): Promise<ProfileSource> {
    try {
      const items = await observeBackend(source,title,{accountId:id},()=>work(async(path,sql)=>{
        const response = await fetch(new URL(path,instance),{
          method:sql ? "POST" : "GET",headers:{Authorization:"Bearer "+bearer,"Content-Type":"application/json"},
          body:sql ? JSON.stringify({sql}) : undefined,signal,cache:"no-store",
        });
        if (!response.ok) throw Error("HTTP "+response.status);
        return response;
      }));
      return {title,items};
    } catch(error) {
      const status = error instanceof Error && /^HTTP \d{3}$/.test(error.message) ? error.message : null;
      return {title,items:[],error:signal.aborted ? "The lookup timed out." : status ? "Salesforce returned "+status+"." : "The source did not return a readable response."};
    }
  }
  return Promise.all([
    read("Data 360 account","Data 360",async request=>{
      const sql = `SELECT "ssot__Name__c" FROM "ssot__Account__dlm" WHERE "ssot__Id__c" IN ('${id}','${id.slice(0,15)}') LIMIT 1`;
      const response = await request("/services/data/v68.0/ssot/query-sql",sql);
      const result = await response.json();
      if (!Array.isArray(result.data)) throw Error("Invalid rows");
      if (!result.data.length) return [];
      return [String(result.data[0][0] || "Matching account found")];
    }),
    read("Recent completed activities","Salesforce CRM",async request=>{
      const q = "SELECT Subject,ActivityDate FROM Task WHERE AccountId='"+id+"' AND IsClosed=true ORDER BY ActivityDate DESC NULLS LAST LIMIT 3";
      const response = await request("/services/data/v68.0/query?"+new URLSearchParams({q}));
      const {records} = await response.json();
      return records.map((r:{Subject:string;ActivityDate:string|null})=>[r.Subject,r.ActivityDate].filter(Boolean).join(" · "));
    }),
    read("Recent closed opportunities","Salesforce CRM",async request=>{
      const q = "SELECT Name,StageName,CloseDate FROM Opportunity WHERE AccountId='"+id+"' AND IsClosed=true ORDER BY CloseDate DESC LIMIT 3";
      const response = await request("/services/data/v68.0/query?"+new URLSearchParams({q}));
      const {records} = await response.json();
      return records.map((r:{Name:string;StageName:string;CloseDate:string})=>[r.Name,r.StageName,r.CloseDate].filter(Boolean).join(" · "));
    }),
  ]);
}
