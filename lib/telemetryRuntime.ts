/** Only the Models API has a user-selectable model. */
export function telemetryRuntime(mode?: string, model?: string) {
  if (mode === "models") return "models/" + (model ?? "");
  return mode === "coworker" ? "coworker" : "horizon";
}

export function telemetryRunScope(jar: {get(name:string): {value:string} | undefined}) {
  return [telemetryRuntime(jar.get("hz-runtime")?.value, jar.get("hz-model")?.value),
    jar.get("hz-telemetry-run")?.value ?? "",jar.get("hz-portfolio")?.value ?? ""];
}
