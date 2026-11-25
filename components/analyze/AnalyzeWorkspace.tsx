import { ModelList } from "./ModelList";
import { AnalyzeMobileSidebar } from "./AnalyzeMobileSidebar";
import { TokenSpendPanel } from "@/components/horizon/TokenSpendPanel";

/**
 * 2-column shell for /analyze and /analyze/[modelId].
 *
 * - ≥1024px : 280px model sidebar + main column
 * - <1024px : main column only; the model picker lives in a slide-in
 *             drawer triggered by AnalyzeMobileSidebar.
 *
 * Matches the spec's §T2-4 mock — narrower than Ask My Data's 3-column
 * because the right-rail surface in Analyze (governance trail) is a
 * slide-in drawer (T2-5), not a persistent rail.
 */
export function AnalyzeWorkspace({ children }: { children: React.ReactNode }) {
  return (
    <div className="research">
      <aside><ModelList/><TokenSpendPanel/></aside>
      <section className="research-work">{children}</section>
    </div>
  );
}
