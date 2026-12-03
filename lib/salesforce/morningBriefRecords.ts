import { lifeEventItem, formatBriefDates } from "@/lib/briefPresentation";
import { portfolioLifeEvents } from "./portfolioLifeEvents";
import { crmRows } from "@/lib/mcp/jdoOperations";
import type { BriefItem, MorningBrief } from "@/types/horizon";

type Account = {Id:string; Name:string};
type Task = {Subject:string; ActivityDate:string; Account?:Account};
type Deal = {Name:string; StageName:string; CloseDate:string; Account?:Account};

export async function loadMorningBriefRecords(token: string, owner: string, greeting: string, signal: AbortSignal): Promise<MorningBrief & {incomplete:boolean}> {
  if (!/^005[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(owner)) throw Error("Invalid portfolio owner.");
  const [events, tasks, deals] = await Promise.all([
    portfolioLifeEvents(token, owner, signal),
    crmRows<Task>(token, `SELECT Subject,ActivityDate,Account.Id,Account.Name FROM Task WHERE OwnerId='${owner}' AND IsClosed=false AND ActivityDate=LAST_N_DAYS:14 ORDER BY ActivityDate DESC, Id LIMIT 3`, signal).catch(() => undefined),
    crmRows<Deal>(token, `SELECT Name,StageName,CloseDate,Account.Id,Account.Name FROM Opportunity WHERE OwnerId='${owner}' AND IsClosed=false AND (CloseDate=TODAY OR CloseDate=NEXT_N_DAYS:7) ORDER BY CloseDate, Id LIMIT 3`, signal).catch(() => undefined),
  ]);
  signal.throwIfAborted();
  if (!events && !tasks && !deals) throw Error("Portfolio records are temporarily unavailable.");
  const tasksToReview: BriefItem[] = [];
  const dealsToReview: BriefItem[] = [];
  // Prefer upcoming events within 45 days; otherwise a recent milestone precedes a distant one.
  const day = new Date().toLocaleDateString("en-CA", {timeZone:process.env.DEMO_BANKER_TZ || "America/New_York"});
  const horizon = new Date(day + "T00:00:00Z");
  horizon.setUTCDate(horizon.getUTCDate() + 45);
  const near = horizon.toISOString().slice(0,10);
  const lead = events?.find(row => row.event_date.slice(0,10) >= day && row.event_date.slice(0,10) <= near)
    ?? events?.find(row => row.event_date.slice(0,10) < day) ?? events?.[0];
  for (const task of tasks ?? []) tasksToReview.push({
    headline: task.Subject, why: "This open task is due " + formatBriefDates(task.ActivityDate) + ".",
    suggested_action: "Review the task and confirm the next step.", client_id: task.Account?.Id, client_name: task.Account?.Name, sources:["salesforce_crm"],
  });
  for (const deal of deals ?? []) dealsToReview.push({
    headline: deal.Name, why: deal.StageName + " opportunity with a target close date of " + formatBriefDates(deal.CloseDate) + ".",
    suggested_action: "Confirm the next milestone before the target close date.", client_id: deal.Account?.Id, client_name: deal.Account?.Name, sources:["salesforce_crm"],
  });
  const firstTask = tasksToReview.shift(), firstDeal = dealsToReview.shift();
  const nearTerm = deals?.[0]?.CloseDate?.slice(0,10) === day ? [firstDeal,firstTask] : [firstTask,firstDeal];
  const items = [lead && lifeEventItem(lead), ...nearTerm, ...tasksToReview, ...dealsToReview]
    .filter((item): item is BriefItem => !!item);
  const incomplete = !tasks || !deals || !events;
  return {greeting, items, incomplete, right_now_index:0, recent_life_events:events,
    signoff: incomplete ? "Some portfolio records were unavailable for this brief." :
      items.length ? "" : "No matching life events, recent open tasks or opportunities closing this week were found."};
}
