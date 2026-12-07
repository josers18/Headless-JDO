/** Publish execution metadata in this browser tab only. */
export function observeTurn(surface: string, signal?: AbortSignal, description?:string) {
  const id = crypto.randomUUID();
  const send = (event: { type: string }) => {
    document.dispatchEvent(new CustomEvent("horizon-turn", { detail: { id, surface, event } }));
  };
  const summary=description?.replace(/\s+/g," ").trim();
  const start={type:"start",description:summary && summary.length>120 ? summary.slice(0,119).trimEnd()+"…" : summary};
  send(start);
  const cancel = () => send({ type: "cancelled" });
  signal?.addEventListener("abort", cancel, { once: true });
  const report = <T extends { type: string }>(event: T) => {
    if (["done", "error", "cancelled"].includes(event.type)) signal?.removeEventListener("abort", cancel);
    if (["mcp_payload_usage","mcp_dispatch", "done", "error", "cancelled", "inference_meta", "usage_meta", "iteration_usage", "tool_result", "tool_use", "tool_call", "run_latency", "cached"].includes(event.type)) send(event);
  };
  return Object.assign(report, {id});
}
