import assert from "node:assert/strict";
import type { Run, Wire } from "../lib/client/siteTelemetry";
import { backendProcesses, trajectoryHops } from "../lib/client/trajectory";

const run:Run = {
  id:"run-a", number:1, surface:"Ask Horizon", started:1, status:"Completed",
  iterations:[{iteration:1,observedAt:2,inputTokens:8,outputTokens:3,exact:true}],
  steps:[{callId:"same",server:"salesforce_crm",tool:"Read account",status:"ok",preview:"Found",observedAt:3}],
  dispatches:[{callId:"same",server:"platform.sobject-reads",tool:"soqlQuery",mcp:true,observedAt:4}],
};
const physical = {server:"platform.sobject-reads",tool:"soqlQuery",mcp:true,status:"ok" as const,durationMs:18};
const wire:Wire[] = [
  {id:"same",runId:run.id,at:5,step:physical},
  {id:"repeat",runId:run.id,at:7,step:physical},
  {id:"other",runId:"another run",at:6,step:physical},
];
const hops=trajectoryHops(run,wire);
assert.deepEqual(hops.map(h=>h.key),["turn-1","call-same","call-repeat"]);
const merged=hops[1]!;
assert(merged.kind==="call");
assert.deepEqual([merged.at,merged.step.server,merged.step.preview,merged.step.durationMs],[3,physical.server,"Found",18]);
assert.equal(trajectoryHops({...run,iterations:[],dispatches:[],steps:[]},[]).length,0);
console.log("Trajectory ordering, physical-call correlation, repeated calls and session isolation passed.");

const standalone = (id:string,processId:string):Wire=>({id,processId,caller:"/api/sf/labels",at:6,step:physical});
const grouped=backendProcesses([run],[...wire,standalone("one","p"),standalone("two","p"),standalone("concurrent","q")]);
assert.deepEqual(grouped.map(g=>g.calls.map(c=>c.id)),[["other"],["one","two"],["concurrent"]]);
