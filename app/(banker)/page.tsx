import { StudyGlyph } from "@/components/horizon/StudyGlyph";
import { MorningBrief } from "@/components/horizon/MorningBrief";
import { TodaysArc } from "@/components/horizon/TodaysArc";
import { PriorityQueue } from "@/components/horizon/PriorityQueue";
import { PortfolioPulse } from "@/components/horizon/PortfolioPulse";
import { PreDraftedActions } from "@/components/horizon/PreDraftedActions";
import { SignalFeed } from "@/components/horizon/SignalFeed";
import { SectionInsight } from "@/components/horizon/SectionInsight";
import { AgentLog } from "@/components/horizon/AgentLog";
import { TokenSpendPanel } from "@/components/horizon/TokenSpendPanel";
import { getBankerMenuProfile } from "@/lib/salesforce/token";
import { PulseStrip } from "@/components/horizon/PulseStrip";
import { HorizonSignedIn } from "@/components/horizon/HorizonSignedIn";
import { InsightsBatchProvider } from "@/components/horizon/InsightsBatchProvider";
import { SectionContentPresenceProvider } from "@/components/horizon/SectionContentPresence";
import { SectionRail } from "@/components/horizon/SectionRail";

// Force dynamic — we read the Salesforce session cookie server-side to
// decide whether to show the signed-out banner instead of kicking every
// section's SSE stream into a cascade of 401s.
export const dynamic = "force-dynamic";

export default async function HorizonHome() {
  const bankerMenu = await getBankerMenuProfile();
  return (
    <main className="study-home">
        <div className="mast"><div>
          <p className="date">{new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric",timeZone:process.env.DEMO_BANKER_TZ||"America/New_York"}).format(new Date())}</p>
          <h1>{(()=>{const hour=Number(new Intl.DateTimeFormat("en-GB",{hour:"2-digit",timeZone:process.env.DEMO_BANKER_TZ||"America/New_York"}).format(new Date()));return hour<12?"Good morning":hour<18?"Good afternoon":"Good evening"})()}, {bankerMenu?.name.split(" ")[0]}.</h1></div>
        </div>
          <HorizonSignedIn>
            <SectionContentPresenceProvider>
            <InsightsBatchProvider>
              <div id="workspace"><SectionRail/><PulseStrip/><div className="layout">
                <article id="brief" className="feature"><MorningBrief/></article>
                <article id="portfolio" className="feature"><PortfolioPulse/><SectionInsight section="pulse" label="Portfolio pulse"/></article>
                <aside id="signals" className="panel"><SignalFeed/><SectionInsight section="signals" label="Live signals"/></aside>
                <section id="life" data-horizon-section="life" className="milestones"/>
                <section id="queue" className="panel"><PriorityQueue/><SectionInsight section="priority" label="Priority queue"/></section>
                <section id="arc" className="panel"><TodaysArc/></section>
                <section id="drafts" className="panel"><PreDraftedActions/><SectionInsight section="drafts" label="Pre-drafted actions"/></section>
                <div id="session" className="panel" data-horizon-section="activity"><h2><StudyGlyph kind="activity"/>Session activity</h2><AgentLog/><TokenSpendPanel/></div>
              </div></div>
            </InsightsBatchProvider>
            </SectionContentPresenceProvider>
          </HorizonSignedIn>
    </main>
  );
}
