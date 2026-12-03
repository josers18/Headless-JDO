import { crmRows, dispatchRead, withJdoReadSession } from "@/lib/mcp/jdoOperations";
import { profileLayout } from "./profileRecord";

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
  const soql = `SELECT Id,Name,Owner.Name,LastActivityDate,
    (SELECT Id,Name,StageName,Amount,CloseDate FROM Opportunities WHERE IsClosed=false ORDER BY CloseDate LIMIT 5),
    (SELECT Id,Subject,Status,ActivityDate FROM Tasks WHERE IsClosed=false ORDER BY ActivityDate NULLS LAST LIMIT 5),
    (SELECT Id,Subject,Status,Priority FROM Cases WHERE IsClosed=false ORDER BY CreatedDate DESC LIMIT 5)
    FROM Account WHERE Id='${id}' LIMIT 1`;
  const [row] = await crmRows<Account>(banker.access_token,soql,signal);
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

type ProfileRow = Record<string,string|number|null>;
const financialFields = "Id,Name,FinServ__FinancialAccountType__c,FORMAT(FinServ__Balance__c) balanceDisplay,FinServ__Status__c";
const goalFields = "Id,Name,FinServ__Status__c,FinServ__TargetValue__c,FinServ__ActualValue__c,FORMAT(FinServ__TargetValue__c) targetDisplay,FORMAT(FinServ__ActualValue__c) currentDisplay,FinServ__TargetDate__c,LastModifiedDate";
const accountsRelationship = "FinServ__ClientFinancialAccounts__r";
const householdGoals = "FinServ__HouseholdFinancialGoals__r";
const ownerGoals = "FinServ__ClientFinancialGoals__r";
const recent = " ORDER BY LastModifiedDate DESC, Id LIMIT 20";

function childRows(record: Record<string, unknown>, relationship: string): ProfileRow[] {
  const group = record[relationship] as {records?: ProfileRow[]; done?: boolean} | null;
  if (group === null) return [];
  if (!Array.isArray(group?.records) || group.done === false ||
    !group.records.every(row => row && typeof row.Id === "string")) throw Error("Incomplete related records.");
  return group.records;
}

async function financialBatch(id: string, token: string, signal: AbortSignal) {
  const q = `SELECT Id,
    (SELECT ${financialFields} FROM ${accountsRelationship}${recent}),
    (SELECT ${goalFields} FROM ${householdGoals}${recent}),
    (SELECT ${goalFields} FROM ${ownerGoals} WHERE FinServ__Household__c=null${recent})
    FROM Account WHERE Id='${id}' LIMIT 1`;
  const body = await dispatchRead(token, "/services/data/v68.0/query", {q}, signal);
  const record = Array.isArray(body.records) && body.records[0];
  if (typeof record?.Id !== "string" || record.Id.slice(0,15) !== id.slice(0,15)) throw Error("Missing profile record.");
  return record as Record<string,unknown>;
}

/** Each optional Salesforce object can be licensed and shared independently. */
export async function readProfileSections(id:string, banker:StoredToken, signal:AbortSignal) {
  if (!/^001[A-Za-z0-9]{12}(?:[A-Za-z0-9]{3})?$/.test(id)) throw Error("Invalid account");
  return withJdoReadSession(async () => {
    const token = banker.access_token;
    const batch = financialBatch(id, token, signal);
    function fallback<T>(read: () => Promise<T>) {
      signal.throwIfAborted();
      return read();
    }
    const accounts = batch.then(record => childRows(record, accountsRelationship))
      .catch(() => fallback(() => crmRows<ProfileRow>(token, `SELECT ${financialFields} FROM FinServ__FinancialAccount__c WHERE FinServ__PrimaryOwner__c='${id}'${recent}`, signal)));
    const goals = batch.then(record => {
      const rows = [...childRows(record, householdGoals), ...childRows(record, ownerGoals)];
      if (rows.some(row => typeof row.LastModifiedDate !== "string")) throw Error("Missing goal ordering.");
      return rows.sort((a,b) => String(b.LastModifiedDate).localeCompare(String(a.LastModifiedDate)) ||
        Buffer.compare(Buffer.from(String(a.Id)), Buffer.from(String(b.Id)))).slice(0,20);
    }).catch(() => fallback(() => crmRows<ProfileRow>(token, `SELECT ${goalFields} FROM FinServ__FinancialGoal__c WHERE FinServ__Household__c='${id}' OR (FinServ__Household__c=null AND FinServ__PrimaryOwner__c='${id}')${recent}`, signal)));

    async function related(title:string, rows:Promise<ProfileRow[]>, columns:Record<string,string>) {
      const records = await rows;
      return {title, rows:records.map(record => ({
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
      dispatchRead(banker.access_token,"/services/data/v68.0/ui-api/record-ui/"+id,
        {layoutTypes:"Full",modes:"View",optionalFields:"Account.Owner.Name"},signal)
        .then(data=>profileLayout(data as Parameters<typeof profileLayout>[0],id)),
      related("Financial accounts", accounts, {
        FinServ__FinancialAccountType__c:"Type",FinServ__Status__c:"Status",balanceDisplay:"Balance"}),
      related("Financial goals", goals, {
        FinServ__Status__c:"Status",targetDisplay:"Target",currentDisplay:"Current value",FinServ__TargetDate__c:"Target date"}),
      related("Recent life events", crmRows<ProfileRow>(token, "SELECT Id,EventType,EventDate,EventDescription FROM PersonLifeEvent WHERE PrimaryPerson.AccountId='"+id+"' ORDER BY EventDate DESC NULLS LAST LIMIT 20", signal),
        {EventDate:"Event date",EventDescription:"Description"}),
    ] as const);
    const titles = ["Financial accounts","Financial goals","Recent life events"];
    return {
      groups:layout.status === "fulfilled" ? layout.value : [],
      lists:lists.flatMap(result=>result.status==="fulfilled" && result.value.rows.length ? [result.value] : []),
      unavailable:[...(layout.status==="rejected" ? ["Account details"] : []),...titles.filter((_,i)=>lists[i]?.status==="rejected")],
    };
  });
}
