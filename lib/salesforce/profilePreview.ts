import { profileLayout } from "./profileRecord";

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

/** Each optional Salesforce object can be licensed and shared independently. */
export async function readProfileSections(id:string, banker:StoredToken, signal:AbortSignal) {
  if (!/^001[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(id)) throw Error("Invalid account");
  const {instance,bearer} = await runtimeGrant(banker).catch(() => ({
    instance:banker.instance_url, bearer:banker.access_token,
  }));
  async function get(path: string, label: string) {
    return observeBackend("Salesforce REST",label,{accountId:id},async () => {
      const res = await fetch(new URL(path,instance), {headers:{Authorization:"Bearer "+bearer},
        cache:"no-store",signal:AbortSignal.any([signal,AbortSignal.timeout(9000)])});
      if (!res.ok) throw Error("Salesforce HTTP "+res.status);
      return res.json();
    });
  }
  async function related(title:string, soql:string, columns:Record<string,string>) {
    const {records} = await get("/services/data/v68.0/query?"+new URLSearchParams({q:soql}),title);
    return {title, rows:(records as Record<string, string | number | null>[]).map(record => ({
      id:String(record.Id), name:String(record.Name || record.EventType || title),
      progress:typeof record.FinServ__ActualValue__c === "number" && typeof record.FinServ__TargetValue__c === "number" && record.FinServ__TargetValue__c > 0
        ? Math.round(100 * record.FinServ__ActualValue__c / record.FinServ__TargetValue__c) : null,
      fields:Object.entries(columns).flatMap(([key,label])=>{
        const raw = record[key];
        if (raw == null || raw === "") return [];
        const value = typeof raw === "number" ? raw.toLocaleString("en-US",{maximumFractionDigits:2}) : raw;
        return [{label,value}];
      })
    }))};
  }
  const [layout,...lists] = await Promise.allSettled([
    get("/services/data/v68.0/ui-api/record-ui/"+id+"?layoutTypes=Full&modes=View&optionalFields=Account.Owner.Name","Read account layout").then(data=>profileLayout(data,id)),
    related("Financial accounts","SELECT Id,Name,FinServ__FinancialAccountType__c,FORMAT(FinServ__Balance__c) balanceDisplay,FinServ__Status__c FROM FinServ__FinancialAccount__c WHERE FinServ__PrimaryOwner__c='"+id+"' ORDER BY LastModifiedDate DESC LIMIT 20",{
      FinServ__FinancialAccountType__c:"Type",FinServ__Status__c:"Status",balanceDisplay:"Balance"}),
    related("Financial goals","SELECT Id,Name,FinServ__Status__c,FinServ__TargetValue__c,FinServ__ActualValue__c,FORMAT(FinServ__TargetValue__c) targetDisplay,FORMAT(FinServ__ActualValue__c) currentDisplay,FinServ__TargetDate__c FROM FinServ__FinancialGoal__c WHERE FinServ__Household__c='"+id+"' OR (FinServ__Household__c=null AND FinServ__PrimaryOwner__c='"+id+"') ORDER BY LastModifiedDate DESC LIMIT 20",{
      FinServ__Status__c:"Status",targetDisplay:"Target",currentDisplay:"Current value",FinServ__TargetDate__c:"Target date"}),
    related("Recent life events","SELECT Id,EventType,EventDate,EventDescription FROM PersonLifeEvent WHERE PrimaryPerson.AccountId='"+id+"' ORDER BY EventDate DESC NULLS LAST LIMIT 20",{EventDate:"Event date",EventDescription:"Description"}),
  ] as const);
  const titles = ["Financial accounts","Financial goals","Recent life events"];
  return {
    groups:layout.status === "fulfilled" ? layout.value : [],
    lists:lists.flatMap(result=>result.status==="fulfilled" && result.value.rows.length ? [result.value] : []),
    unavailable:[...(layout.status==="rejected" ? ["Account details"] : []),...titles.filter((_,i)=>lists[i]?.status==="rejected")],
  };
}
