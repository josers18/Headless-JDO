"use client";

import { ReasoningTrail, type IterationUsage } from "@/components/horizon/ReasoningTrail";
import type { AskDataTraceStep } from "@/lib/client/useAskDataStream";

export function AskDataTrace({ steps, iterationUsage, defaultOpen }: {
  steps: AskDataTraceStep[];
  iterationUsage?: IterationUsage[];
  defaultOpen?: boolean;
}) {
  return <ReasoningTrail steps={steps.map(step => ({
    ...step,
    tool: step.name,
    server: step.name.includes("__") ? step.name.slice(0, step.name.indexOf("__")) : "",
    status: step.status === "done" ? "ok" : step.status,
  }))} iterationUsage={iterationUsage} defaultOpen={defaultOpen}/>;
}
