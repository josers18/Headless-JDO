import type { BriefItem, BriefLifeEventRow } from "@/types/horizon";

const calendarDate = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });

/** Salesforce date-only fields can arrive as midnight timestamps. Preserve the calendar day. */
export function formatBriefDates(text: string) {
  return text.replace(/\b(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g, (original, day: string) => {
    const date = new Date(day + "T00:00:00Z");
    if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0,10) !== day) return original;
    const display = calendarDate.format(date);
    const clock = /T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?/.exec(original);
    if (!clock || (clock[1] === "00" && clock[2] === "00" && (!clock[3] || clock[3] === "00"))) return display;
    const hours = Number(clock[1]);
    const zone = clock[4] === "Z" ? " UTC" : clock[4] ? " UTC" + clock[4].replace(/([+-]\d{2}):?(\d{2})/, "$1:$2") : "";
    return display + " at " + (hours % 12 || 12) + ":" + clock[2] + (hours < 12 ? " AM" : " PM") + zone;
  });
}

export function lifeEventItem(event: BriefLifeEventRow): BriefItem {
  const type = event.event_type.trim();
  const name = event.client_name;
  const first = name.split(/\s+/)[0];
  let headline = `Check in with ${name} about ${type.toLowerCase()}.`;
  let milestone = type.toLowerCase();
  let action = `Ask ${first} whether this change affects any existing plans or deadlines.`;
  if (/\bbaby\b|new child|childbirth|adoption/i.test(type)) {
    milestone = "the new baby";
    headline = `Check in with ${name} about a growing family.`;
    action = `Ask ${first} which family priorities have changed and whether a savings review would help.`;
  } else if (/retir/i.test(type)) {
    headline = `Talk with ${name} about the transition to retirement.`;
    action = `Ask ${first} which upcoming income or spending changes to plan for first.`;
  } else if (/job|career|promotion/i.test(type)) {
    headline = `Check in with ${name} about a change at work.`;
    action = `Ask ${first} whether the change affects cash flow or savings plans.`;
  } else if (/home|relocat|moving/i.test(type)) {
    headline = `Discuss housing plans with ${name}.`;
    action = `Ask ${first} about timing and any near-term housing expenses.`;
  }
  const detail = event.summary?.trim().replace(/\s*[-–—·]\s*\d{4}-\d{2}-\d{2}.*$/, "").trim();
  const date = formatBriefDates(event.event_date);
  const why = detail && detail.toLowerCase() !== type.toLowerCase()
    ? `${formatBriefDates(detail).replace(/[.!?]$/, "")}. The event is dated ${date}.`
    : `${first}’s profile lists ${date} as the date for ${milestone}.`;
  return { headline, why, suggested_action: action, client_id: event.client_id, client_name: name, sources: ["salesforce_crm"] };
}
