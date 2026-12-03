// Only fixed route names may reach fleet telemetry. Profile and metric identifiers
// stay in the request and are never used as metric labels.
const surfaces = new Set([
  "actions", "analyze-ask", "analyze-followups", "analyze-models", "arc", "arc-drag",
  "ask", "ask-data", "book-contacts", "book-labels", "book-overview", "brief",
  "client", "drafts", "insights", "portfolio-owner", "portfolio-stage", "prep",
  "priority", "pulse", "pulse-strip", "sf", "signals", "telemetry", "visual-research",
]);

export function normalizeUsageSurface(surface?: string) {
  if (!surface || surface === "background") return "background";
  return surfaces.has(surface) ? surface : "other";
}

export function usageSurface(path: string) {
  const route = path.split("/")[2];
  return normalizeUsageSurface(route || "other");
}
