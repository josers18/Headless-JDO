"use client";
import { StudyGlyph } from "@/components/horizon/StudyGlyph";

import { useBookLabels } from "@/lib/client/useBookLabels";
import { useEffect,useState } from "react";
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
    usage,
    state,
    error,
    draftsKickoffPending,
    statuses,
    approve,
    dismiss,
  } = useDrafts();

  const [showAll,setShowAll]=useState(false);
  const active=drafts.filter(d=>statuses[d.id]?.kind!=="dismissed");
  const {labels,steps:labelSteps}=useBookLabels(drafts.map(d=>d.target_id));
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
        <h2><StudyGlyph kind="write"/>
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
          {active.slice(0,showAll?undefined:2).map((d, idx) => {
            const st = statuses[d.id] ?? { kind: "idle" as const };
            if (st.kind === "dismissed") return null;
            return (
              <DraftActionCard
                key={d.id}
                targetLabel={labels[d.target_id]}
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

      {active.length>2 && <button onClick={()=>setShowAll(!showAll)}>{showAll?"Show fewer":"View all "+active.length+" drafts"}</button>}
      {(steps.length > 0 || labelSteps.length > 0 || iterationUsage.length > 0 || !!usage) && (
        <div className="mt-6">
          <ReasoningTrail component="Pre-drafted actions" inferenceMeta={inferenceMeta}
            steps={[...steps,...labelSteps]}
            usage={usage} iterationUsage={iterationUsage}
            defaultOpen={false}
          />
        </div>
      )}
    </div>
  );
}
