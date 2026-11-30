import { observeBackend } from "@/lib/serverActivity";
import { runtimeGrant } from "./runtimeGrant";
import type { StoredToken } from "./token";

type Opportunity = {Id:string; Name:string; StageName:string; Amount:number|null; CloseDate:string};
type Task = {Id:string; Subject:string; Status:string; ActivityDate:string};
type Case = {Id:string; Subject:string; Status:string; Priority:string};
type Account = {
  Id:string; Name:string; Owner?:{Name:string}; LastActivityDate:string|null;
  Opportunities:{records:Opportunity[]}|null; Tasks:{records:Task[]}|null; Cases:{records:Case[]}|null;
};

export async function readProfilePreview(id:string, banker:StoredToken, signal:AbortSignal) {
  if (!/^001[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(id)) return null;
  const {instance,bearer} = await runtimeGrant(banker).catch(() => ({
    instance:banker.instance_url, bearer:banker.access_token,
  }));
  const soql = `SELECT Id,Name,Owner.Name,LastActivityDate,
    (SELECT Id,Name,StageName,Amount,CloseDate FROM Opportunities WHERE IsClosed=false ORDER BY CloseDate LIMIT 5),
    (SELECT Id,Subject,Status,ActivityDate FROM Tasks WHERE IsClosed=false ORDER BY ActivityDate NULLS LAST LIMIT 5),
    (SELECT Id,Subject,Status,Priority FROM Cases WHERE IsClosed=false ORDER BY CreatedDate DESC LIMIT 5)
    FROM Account WHERE Id='${id}' LIMIT 1`;
  const url = new URL("/services/data/v68.0/query",instance);
  url.searchParams.set("q",soql);
  const row = await observeBackend("Salesforce REST","Read relationship overview",{soql},async () => {
    const res = await fetch(url,{headers:{Authorization:"Bearer "+bearer},cache:"no-store",signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])});
    if (!res.ok) throw Error("Account lookup returned HTTP "+res.status);
    return ((await res.json()).records as Account[])[0];
  });
  if (!row) return null;
  const opportunities = (row.Opportunities?.records ?? []).map(r=>({id:r.Id,name:r.Name,stage:r.StageName,amount:r.Amount == null ? "" : String(r.Amount),close_date:r.CloseDate}));
  const tasks = (row.Tasks?.records ?? []).map(r=>({id:r.Id,subject:r.Subject,status:r.Status,due_date:r.ActivityDate}));
  const cases = (row.Cases?.records ?? []).map(r=>({id:r.Id,subject:r.Subject,status:r.Status,priority:r.Priority}));
  const summary = [row.Owner?.Name && "Relationship owner: "+row.Owner.Name+".",
    row.LastActivityDate && "Last recorded activity: "+row.LastActivityDate+".",
    opportunities[0] && "Open opportunity: "+opportunities[0].name+" ("+opportunities[0].stage+")."
  ].filter(Boolean).join(" ") || "Account details retrieved from Salesforce.";
  return {client_id:row.Id,name:row.Name,summary,opportunities,tasks,cases};
}
