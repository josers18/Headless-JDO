import { crmRows, UnsupportedCrmObject } from "@/lib/mcp/jdoOperations";
import type { BriefLifeEventRow } from "@/types/horizon";

type Row = {
  EventType?: string;
  EventDate?: string;
  EventDescription?: string;
  PrimaryPerson?: { Account?: { Id: string; Name: string } };
  FinServ__Client__r?: { Id: string; Name: string };
  FinServ__EventType__c?: string;
  FinServ__EventDate__c?: string;
  FinServ__DiscussionNote__c?: string;
};

export async function portfolioLifeEvents(token: string, owner: string, signal: AbortSignal) {
  if (!/^005[a-zA-Z0-9]{12}(?:[a-zA-Z0-9]{3})?$/.test(owner)) throw Error("Invalid portfolio owner.");
  const sources = [
    { object: "PersonLifeEvent", client: "PrimaryPerson.Account", date: "EventDate", fields: "EventType, EventDescription" },
    { object: "FinServ__LifeEvent__c", client: "FinServ__Client__r", date: "FinServ__EventDate__c", fields: "FinServ__EventType__c, FinServ__DiscussionNote__c" },
  ];
  let checked = false;
  let failed = false;
  for (const { object, client, date, fields } of sources) {
    const base = `SELECT ${client}.Id, ${client}.Name, ${date}, ${fields} FROM ${object}
      WHERE (OwnerId='${owner}' OR ${client}.OwnerId='${owner}') AND ${client}.Id != null`;
    try {
      const [upcoming, recent] = await Promise.all([
        crmRows<Row>(token, base + ` AND (${date}=TODAY OR ${date}=NEXT_N_DAYS:365) ORDER BY ${date}, Id LIMIT 5`, signal),
        crmRows<Row>(token, base + ` AND ${date}=LAST_N_DAYS:180 AND ${date}<TODAY ORDER BY ${date} DESC, Id LIMIT 5`, signal),
      ]);
      checked = true;
      const events: BriefLifeEventRow[] = [];
      for (const row of [...upcoming, ...recent]) {
        const account = row.PrimaryPerson?.Account ?? row.FinServ__Client__r;
        const type = row.EventType ?? row.FinServ__EventType__c;
        const day = row.EventDate ?? row.FinServ__EventDate__c;
        if (account?.Id && account.Name && type && day) {
          events.push({ client_id: account.Id, client_name: account.Name, event_type: type,
            event_date: day, summary: row.EventDescription || row.FinServ__DiscussionNote__c || type });
        }
      }
      if (events.length) return events.slice(0, 5);
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof UnsupportedCrmObject)) failed = true;
    }
  }
  return checked && !failed ? [] : undefined;
}
