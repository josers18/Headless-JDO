"use client";

import { ReasoningTrail, type IterationUsage } from "@/components/horizon/ReasoningTrail";
import type { AskDataTraceStep } from "@/lib/client/useAskDataStream";

export function AskDataTrace({ component = "Ask My Data", steps, iterationUsage, defaultOpen }: {
  component?: string;
  steps: AskDataTraceStep[];
  iterationUsage?: IterationUsage[];
  defaultOpen?: boolean;
}) {
  const run = iterationUsage?.at(-1);
  return <ReasoningTrail inferenceMeta={run?.model && run.backend ? {model:run.model,backend:run.backend,endpoint:run.endpoint} : null} component={component} steps={steps.map(step => ({
    ...step,
    tool: step.name,
    server: step.name.includes("__") ? step.name.slice(0, step.name.indexOf("__")) : "",
    status: step.status === "done" ? "ok" : step.status,
  }))} iterationUsage={iterationUsage} defaultOpen={defaultOpen}/>;
}
