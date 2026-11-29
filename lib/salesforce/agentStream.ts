import { createParser } from "eventsource-parser";

import { partialStringField } from "../partialStringField";

export type AgentProgress = {type:"progress"|"chunk"|"reset";text:string};
export async function readAgentReply(response:Response, notify?:(event:AgentProgress)=>void) {
  if (!response.body) throw Error("Salesforce returned no message stream.");
  let traceId: string | undefined, chunks = "", ended = false;
  const messages:string[] = [];
  let segment="", emitted=0;
  const parser = createParser({onEvent(frame) {
    if (frame.data === "[DONE]") return;
    const event = JSON.parse(frame.data), msg = event.message ?? {};
    traceId ??= event.traceId;
    const text = typeof msg.message === "string" ? msg.message : "";
    switch (msg.type) {
      case "LightningChunk": {
        if (msg.offset === 0) {
          segment=""; emitted=0;
          if (msg.lightningType === "propertyType/search__toolBatch") notify?.({type:"progress",text:"Search Agent is running tools…"});
          else if (chunks && msg.lightningType === "propertyType/search__agentMessage") {
            chunks += "\n\n"; notify?.({type:"chunk",text:"\n\n"});
          }
        }
        if (msg.lightningType === "propertyType/search__agentMessage" && typeof msg.value === "string") {
          segment += msg.value;
          const decoded = partialStringField(segment,"content");
          const delta = decoded.slice(emitted);
          if (delta) { emitted=decoded.length; chunks+=delta; notify?.({type:"chunk",text:delta}); }
        }
        break;
      }
      case "ProgressIndicator": if(text) notify?.({type:"progress",text}); break;
      case "TextChunk": chunks += text; notify?.({type:"chunk",text}); break;
      case "ValidationFailureChunk": segment=""; emitted=0; chunks = ""; messages.length = 0; notify?.({type:"reset",text:""}); break;
      case "Inform": {
        const parts = Array.isArray(msg.result) ? msg.result.flatMap((part:{type:string;value?:{content?:string}}) =>
          part.type === "propertyType/search__agentMessage" && typeof part.value?.content === "string" ? [part.value.content] : []) : [];
        if(msg.isContentSafe === false) {
          chunks=""; messages.length=0;notify?.({type:"reset",text:""});throw Error("Salesforce withheld this response.");
        }
        if(parts.length) messages.push(parts.join("\n\n")); else if(text) messages.push(text);
        break;
      }
      case "Confirm": if(text) messages.push(text); break;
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
