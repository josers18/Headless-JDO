import { VisualResearch } from "./VisualResearch";
import { ThreadList } from "./ThreadList";
import { ContextRail } from "./ContextRail";
import { AskMobileSidebar } from "./AskMobileSidebar";

/**
 * 3-column workspace shell for /ask and /ask/[threadId] (spec §T1-2).
 *
 * Breakpoints:
 *  - ≥1280px (xl) : threads sidebar (260px) + main + context rail (260px)
 *  - 1024–1279px  : threads sidebar (260px) + main; context rail hides
 *  - <1024px      : main column only; thread picker lives in a slide-in
 *                   drawer triggered by AskMobileSidebar. ContextRail
 *                   stays desktop-only — it's a power-user surface.
 *
 * The sidebar is `sticky` at the top of the main scroll context so it
 * scrolls with the workspace but stays pinned while messages accumulate
 * in the main column.
 */
export function AskWorkspace({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="research">
      <aside><ThreadList/></aside><section><div className="research-work">{children}</div>
        <VisualResearch/><details><summary>Data context and usage</summary><ContextRail/></details>
      </section>
    </div>
  );
}
