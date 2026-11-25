import { cookies } from "next/headers";
import { HorizonMark } from "@/components/brand/HorizonMark";
import { HeaderClock } from "@/components/horizon/HeaderClock";
import { MorningBrief } from "@/components/horizon/MorningBrief";
import { TodaysArc } from "@/components/horizon/TodaysArc";
import { PriorityQueue } from "@/components/horizon/PriorityQueue";
import { PortfolioPulse } from "@/components/horizon/PortfolioPulse";
import { PreDraftedActions } from "@/components/horizon/PreDraftedActions";
import { SignalFeed } from "@/components/horizon/SignalFeed";
import { SectionInsight } from "@/components/horizon/SectionInsight";
import { AgentLog } from "@/components/horizon/AgentLog";
import { TokenSpendPanel } from "@/components/horizon/TokenSpendPanel";
import { ThemeSwitcher } from "@/components/horizon/ThemeSwitcher";
import { getBankerMenuProfile } from "@/lib/salesforce/token";
import { InstitutionDemoMode } from "@/components/horizon/InstitutionDemoMode";
import { PulseStrip } from "@/components/horizon/PulseStrip";
import { SignInBanner } from "@/components/horizon/SignInBanner";
import { HorizonSignedIn } from "@/components/horizon/HorizonSignedIn";
import { InsightsBatchProvider } from "@/components/horizon/InsightsBatchProvider";
import { SectionContentPresenceProvider } from "@/components/horizon/SectionContentPresence";
import { SectionRail } from "@/components/horizon/SectionRail";

// Force dynamic — we read the Salesforce session cookie server-side to
// decide whether to show the signed-out banner instead of kicking every
// section's SSE stream into a cascade of 401s.
export const dynamic = "force-dynamic";

export default async function HorizonHome() {
  const signedIn = Boolean((await cookies()).get("hz_sf")?.value);
  const bankerMenu = signedIn ? await getBankerMenuProfile() : null;

  return (
    <main className="observatory-home relative mx-auto w-full max-w-[960px] px-6 pb-56 xl:max-w-[1400px] xl:pl-[200px]">
      {!signedIn && (
        <>
          <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 pt-12 animate-fade-rise md:pt-16">
            <div className="flex min-w-0 items-center">
              <HorizonMark />
            </div>
            <div
              className="font-display text-[15px] font-bold tracking-tight text-text md:text-[17px]"
              aria-label="Section: Today"
            >
              Today
            </div>
            <div className="flex items-center justify-end gap-3">
              <ThemeSwitcher />
              <HeaderClock />
            </div>
          </header>
          <InstitutionDemoMode />
        </>
      )}

      {signedIn && (
        <div className="obs-mast">
          <p>{new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric",timeZone:process.env.DEMO_BANKER_TZ||"America/New_York"}).format(new Date())}</p>
          <h1>{(()=>{const hour=Number(new Intl.DateTimeFormat("en-GB",{hour:"2-digit",timeZone:process.env.DEMO_BANKER_TZ||"America/New_York"}).format(new Date()));return hour<12?"Good morning":hour<18?"Good afternoon":"Good evening"})()}, {bankerMenu?.name.split(" ")[0]}.</h1><PulseStrip/>
        </div>
      )}

      {!signedIn && (
        <section className="mt-16 animate-fade-rise stagger-1">
          <SignInBanner />
        </section>
      )}

      {signedIn && <SectionRail />}

      {signedIn && (
        <>
          <HorizonSignedIn>
            <SectionContentPresenceProvider>
            <InsightsBatchProvider>
              <div className="obs-grid">
                <div className="obs-card obs-brief"><MorningBrief/></div>
                <div className="obs-card obs-pulse"><PortfolioPulse/><SectionInsight section="pulse" label="Portfolio pulse"/></div>
                <aside className="obs-signals"><SignalFeed/><SectionInsight section="signals" label="Live signals"/></aside>
                <section id="obs-life" data-horizon-section="life" className="obs-life"/>
                <div className="obs-card obs-queue"><PriorityQueue/><SectionInsight section="priority" label="Priority queue"/></div>
                <div className="obs-card obs-arc"><TodaysArc/></div>
                <div className="obs-card obs-drafts"><PreDraftedActions/><SectionInsight section="drafts" label="Pre-drafted actions"/></div>
                <div className="obs-activity" data-horizon-section="activity"><h2>Session activity</h2><AgentLog/><TokenSpendPanel/></div>
              </div>
            </InsightsBatchProvider>
            </SectionContentPresenceProvider>
          </HorizonSignedIn>


        </>
      )}
    </main>
  );
}
