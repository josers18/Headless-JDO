import { bedrockModels } from "@/lib/inference/bedrock";
import { ObservatoryShell } from "@/components/horizon/ObservatoryShell";
import { getBankerMenuProfile } from "@/lib/salesforce/token";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { SignInBanner } from "@/components/horizon/SignInBanner";
import { SessionUsageProvider } from "@/components/horizon/SessionUsageProvider";

export const dynamic = "force-dynamic";

export default async function BankerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const signedIn = Boolean((await cookies()).get("hz_sf")?.value);

  // SessionUsageProvider wraps every banker surface (Today / Ask / Analyze)
  // so the token-spend tally is one shared, cross-tab total — the panel reads
  // from a single hz_sid session in Postgres regardless of which tab spent the
  // tokens. Each surface mounts the panel in-flow in its own right rail /
  // sidebar (Today aside, Ask ContextRail, Analyze model sidebar).
  if (signedIn) {
    const jar=await cookies();
    const runtime=jar.get("hz-runtime")?.value;
    return <SessionUsageProvider><ObservatoryStyles/><ObservatoryShell bedrockChoices={bedrockModels()} mode={runtime==="models"||runtime==="coworker"?runtime:"horizon"} model={jar.get("hz-model")?.value||""} banker={await getBankerMenuProfile()}><Suspense fallback={null}>{children}</Suspense></ObservatoryShell></SessionUsageProvider>;
  }
  return <><ObservatoryStyles/><SignInBanner/></>;
}


// Use the same public stylesheet the design reference loads.
function ObservatoryStyles() {
  return <><link rel="stylesheet" href="/observatory/design.css" precedence="observatory"/><link rel="stylesheet" href="/observatory/live.css" precedence="live-controls"/></>;
}
