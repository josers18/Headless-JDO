import { parseModelPreferences,effectiveModel } from "@/lib/sectionModels";
import { bedrockModel,bedrockModels,usesBedrock } from "@/lib/inference/bedrock";
import { readAgentReply, type AgentProgress } from "./agentStream";
import { rememberUsage } from "@/lib/salesforce/usageLookup";
import { cookies } from "next/headers";
import { RuntimeAccessError, runtimeGrant } from "./runtimeGrant";
import { ensureFreshToken } from "./token";
import { agentRequest, startAgentSession } from "./agentApi";

export async function bedrockSectionModel(section?:string) {
  let model:string;
  try {
    model=effectiveModel(parseModelPreferences((await cookies()).get("hz-models-horizon")?.value),section);
  } catch { return bedrockModel(); }
  return usesBedrock() && bedrockModels().includes(model) ? model : bedrockModel();
}
export async function workspaceRuntime(section?:string) {
  // Maintenance jobs also call the inference library without an HTTP request.
  let jar;
  try {
    jar = await cookies();
  } catch {
    return null;
  }
  const mode = jar.get("hz-runtime")?.value;
  if (mode !== "coworker" && mode !== "models") return null;
  const model =
    mode === "coworker" ? "Search Agent" : effectiveModel(parseModelPreferences(jar.get("hz-models-models")?.value), section) || jar.get("hz-model")?.value;
  if (!model || (mode === "models" && !/^[\w]{1,200}$/.test(model)))
    throw Error("Choose a Salesforce model in workspace settings.");
  return { mode, model } as const;
}

export async function workspaceConnection() {
  const banker = await ensureFreshToken();
  if (!banker) throw new RuntimeAccessError(401,"Sign in to Horizon to use this runtime.");
  const grant = await runtimeGrant(banker);
  return { ...grant, user: banker.user_id!, mcpToken: banker.access_token };
}

export async function searchAnswer(
  bearer: string,
  instance: string,
  question: string,
  notify?: (event:AgentProgress)=>void,
  signal?:AbortSignal,
) {
  const agentId = process.env.SF_COWORKER_AGENT_ID;
  if (!agentId) throw Error("Search Agent is unavailable.");
  const start = await startAgentSession(bearer, agentId, instance,signal);
  if (!start.ok)
    throw Error("Search Agent session returned HTTP " + start.status);
  const { sessionId } = await start.json();
  if (typeof sessionId !== "string" || !sessionId)
    throw Error("Search Agent returned no session.");
  const path = "/sessions/" + encodeURIComponent(sessionId);
  try {
    const response = await agentRequest(bearer, path + "/messages/stream", "POST", {
      message: { type: "Text", sequenceId: 1, text: question },
    },signal);
    if (!response.ok)
      throw Error("Search Agent returned HTTP " + response.status);
    const {text,traceId} = await readAgentReply(response,notify);
    await rememberUsage(traceId ? "trace" : "session", traceId ?? sessionId);
    return text;
  } finally {
    await agentRequest(bearer, path, "DELETE",undefined,signal ? AbortSignal.timeout(2000) : undefined).catch(() => {});
  }
}
