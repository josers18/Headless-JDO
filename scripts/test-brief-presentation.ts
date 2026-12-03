import assert from "node:assert/strict";
import { lifeEventItem, formatBriefDates } from "../lib/briefPresentation";

const event = {client_id:"001", client_name:"Sample Client", event_date:"2026-11-16T00:00:00.000+0000", event_type:"Baby", summary:"Baby"};
const item = lifeEventItem(event);
assert.ok(item.headline.includes("Sample Client") && /family/.test(item.headline));
assert.match(item.why, /November 16, 2026/);
assert.doesNotMatch(item.why, /T00:00/);
assert.match(item.suggested_action, /priorities/);
assert.match(lifeEventItem({...event, summary:"The client asked about education savings."}).why, /asked about education savings/);
assert.equal(formatBriefDates("Due 2026-01-01 and 2026-11-16T00:00:00.000+0000."), "Due January 1, 2026 and November 16, 2026.");
assert.equal(formatBriefDates("Meet 2026-11-16T15:30:00Z"), "Meet November 16, 2026 at 3:30 PM UTC");
