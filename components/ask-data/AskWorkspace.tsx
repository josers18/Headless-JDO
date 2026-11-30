import { VisualResearch } from "./VisualResearch";
import { ThreadList } from "./ThreadList";
import { ContextRail } from "./ContextRail";

export function AskWorkspace({ children }: { children: React.ReactNode }) {
  return <>
    <div className="research">
      <aside><ThreadList /></aside>
      <section>
        <div className="research-work ask-canvas">{children}</div>
        <details><summary>Data context and usage</summary><ContextRail /></details>
      </section>
    </div>
    <section className="ask-visual-research" aria-label="Visual research"><VisualResearch /></section>
  </>;
}
