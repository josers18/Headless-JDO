import assert from "node:assert/strict";
import { askThreadSnapshot, restoreAskHistory } from "../lib/ask/thread";
import { askAnythingPrompt } from "../lib/prompts/ask-anything";
import type { AskThreadMessage } from "../types/ask-thread";

const user: AskThreadMessage = {role:"user",content:'Compare "renewal"\nand deposits.'};
for (const prior of [false,true]) {
  const prompt = askAnythingPrompt(user.content as string,{bankerUserId:"test-banker",hasPriorToolContext:prior,scrollContext:prior?"Portfolio pulse":undefined});
  const wrapped:AskThreadMessage={role:"user",content:prompt};
  const result:AskThreadMessage={role:"tool",tool_call_id:"read",content:"2 records"};
  const answer:AskThreadMessage={role:"assistant",content:"Two records."};
  const previous:AskThreadMessage[] = prior ? [user,answer] : [];
  assert.deepEqual(restoreAskHistory([wrapped,result,answer]),[user,result,answer]);
  assert.deepEqual(askThreadSnapshot([...previous,user],[...previous,wrapped,result,answer]),[...previous,user,result,answer]);
  assert.deepEqual(restoreAskHistory([user,answer]),[user,answer]);
}
console.log("Ask history preserves the original questions, answers and tool context.");
