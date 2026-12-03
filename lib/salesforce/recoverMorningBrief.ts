import { crmRows } from "@/lib/mcp/jdoOperations";
import type { BriefItem, BriefLifeEventRow, MorningBrief } from "@/types/horizon";

type Account = {Id:string;Name:string};
type Task = {Subject:string;ActivityDate:string;Account?:Account};
type Deal = {Name:string;StageName:string;CloseDate:string;Account?:Account};

export async function recoverMorningBrief(token:string,owner:string,greeting:string,signal:AbortSignal,events:BriefLifeEventRow[] | undefined):Promise<MorningBrief> {
  if (!/^005[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(owner)) throw Error("Invalid portfolio owner.");
  const [tasks,deals] = await Promise.all([
    crmRows<Task>(token,`SELECT Subject,ActivityDate,Account.Id,Account.Name FROM Task WHERE OwnerId='${owner}' AND IsClosed=false AND ActivityDate=LAST_N_DAYS:14 ORDER BY ActivityDate DESC LIMIT 3`,signal),
    crmRows<Deal>(token,`SELECT Name,StageName,CloseDate,Account.Id,Account.Name FROM Opportunity WHERE OwnerId='${owner}' AND IsClosed=false AND (CloseDate=TODAY OR CloseDate=NEXT_N_DAYS:7) ORDER BY CloseDate LIMIT 3`,signal),
  ]);
  const first=events?.[0];
  const items:BriefItem[]=[
    ...(first ? [{headline:first.client_name+" · "+first.event_type,why:"Recorded event date: "+first.event_date,
      suggested_action:"Review the life event before the next client conversation.",client_id:first.client_id,client_name:first.client_name}] : []),
    ...tasks.map(t=>({headline:t.Subject,why:"Open task due "+t.ActivityDate+".",suggested_action:"Review the task and confirm the next step.",client_id:t.Account?.Id,client_name:t.Account?.Name})),
    ...deals.map(d=>({headline:d.Name,why:d.StageName+" opportunity with a target close date of "+d.CloseDate+".",suggested_action:"Confirm the next milestone before the target close date.",client_id:d.Account?.Id,client_name:d.Account?.Name})),
  ].slice(0,3).map(item=>({...item,sources:["salesforce_crm"]}));
  return {greeting,items,right_now_index:0,recent_life_events:events,signoff:items.length?"":"No recent open tasks or opportunities closing this week were found for this portfolio."};
}
