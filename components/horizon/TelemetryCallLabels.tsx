import { Server, Wrench } from "lucide-react";
import { mcpServerName, mcpToolName } from "@/lib/mcp/displayNames";

export function TelemetryCallLabels({server,tool}:{server:string;tool:string}) {
  return <span className="telemetry-call-labels">
    <span className="telemetry-server-label"><Server size={13} aria-hidden="true"/><span className="sr-only">Server </span>{mcpServerName(server)}</span>
    <span className="telemetry-tool-label"><Wrench size={13} aria-hidden="true"/><span className="sr-only">Tool </span>{mcpToolName(tool)}</span>
  </span>;
}
