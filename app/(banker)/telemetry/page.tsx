import { CallTrajectory } from "@/components/horizon/CallTrajectory";

export default async function TelemetryPage({searchParams}:{searchParams:Promise<{call?:string}>}) {
  return <main className="trajectory-page"><CallTrajectory initial={(await searchParams).call}/></main>;
}
