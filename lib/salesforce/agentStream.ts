import { createParser } from "eventsource-parser";

export type AgentProgress = {type:"progress"|"chunk"|"reset";text:string};
export async function readAgentReply(response:Response, notify?:(event:AgentProgress)=>void) {
  if (!response.body) throw Error("Salesforce returned no message stream.");
  let traceId: string | undefined, chunks = "", ended = false;
  const messages:string[] = [];
  const parser = createParser({onEvent(frame) {
    if (frame.data === "[DONE]") return;
    const event = JSON.parse(frame.data), msg = event.message ?? {};
    traceId ??= event.traceId;
    const text = typeof msg.message === "string" ? msg.message : "";
    switch (msg.type) {
      case "ProgressIndicator": if(text) notify?.({type:"progress",text}); break;
      case "TextChunk": chunks += text; notify?.({type:"chunk",text}); break;
      case "ValidationFailureChunk": chunks = ""; messages.length = 0; notify?.({type:"reset",text:""}); break;
      case "Inform": if(text) messages.push(text); break;
      case "EndOfTurn": ended = true; break;
      case "Error": throw Error("Search Agent could not complete this turn.");
    }
  }});
  const reader = response.body.getReader(), decoder = new TextDecoder();
  try {
    while(true) {
      const {value,done} = await reader.read();
      if(done) break;
      parser.feed(decoder.decode(value,{stream:true}));
    }
    parser.feed(decoder.decode()+"\n\n");
  } finally { reader.releaseLock(); }
  const text = messages.length ? messages.join("\n\n") : ended ? chunks : "";
  if(!text) throw Error("Search Agent returned no complete answer.");
  return {text,traceId};
}
