"use client";
import { PencilLine as SectionIcon } from "lucide-react";

import { useEffect } from "react";
import { cn } from "@/lib/utils";
import { InferenceModelBadge } from "./InferenceModelBadge";
import { ReasoningTrail } from "./ReasoningTrail";
import { DraftActionCard } from "./DraftActionCard";
import { useDrafts } from "./DraftsContext";
import { useSectionContentReporter } from "./SectionContentPresence";

// Pre-drafted actions: drafts whose targets are not shown inline on the
// priority queue surface here; matched drafts render under their client row.

export function PreDraftedActions() {
  const {
    inferenceMeta,

    drafts,
    steps,
    iterationUsage,
    state,
    error,
    draftsKickoffPending,
    statuses,
    approve,
    dismiss,
  } = useDrafts();

  const isLoading =
    (state === "streaming" || (state === "idle" && draftsKickoffPending)) &&
    drafts.length === 0;

  const reportPresence = useSectionContentReporter("drafts");
  useEffect(() => {
    reportPresence(drafts.length > 0);
  }, [drafts.length, reportPresence]);

  return (
    <div data-horizon-section="drafts">
      <div className="flex items-baseline justify-between">
        <h2><SectionIcon className="glyph"/>
          Pre-drafted actions
          <InferenceModelBadge meta={inferenceMeta} />
        </h2>
        {state === "streaming" && (
          <span className="font-mono text-[10px] text-text-muted/70">
            drafting…
          </span>
        )}
      </div>

      {isLoading && (
        <div className="mt-6 space-y-3">
          <div className="h-[140px] rounded-xl shimmer" aria-hidden />
          <div className="h-[140px] rounded-xl shimmer" aria-hidden />
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger/90">
          {error}
        </div>
      )}

      {!isLoading &&
        drafts.length === 0 &&
        state !== "streaming" &&
        !error && (
          <p className="mt-6 max-w-prose text-[14px] leading-relaxed text-text-muted">
            No drafts ready. Try again after the morning brief has run.
          </p>
        )}

      {drafts.length > 0 && (
        <ul className="draft-grid">
          {drafts.map((d, idx) => {
            const st = statuses[d.id] ?? { kind: "idle" as const };
            if (st.kind === "dismissed") return null;
            return (
              <DraftActionCard
                key={d.id}
                draft={d}
                index={idx}
                status={st}
                onApprove={approve}
                onDismiss={() => dismiss(d)}
              />
            );
          })}
        </ul>
      )}

      {steps.length > 0 && (
        <div className="mt-6">
          <ReasoningTrail inferenceMeta={inferenceMeta}
            steps={steps}
            iterationUsage={iterationUsage}
            defaultOpen={false}
          />
        </div>
      )}
    </div>
  );
}
