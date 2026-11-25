import { getRedis } from "@/lib/redis";
import { activityChannel,subscribeActivity } from "@/lib/serverActivity";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const channel = await activityChannel();
  if (!channel) return new Response(null, { status: 401 });
  const redis = getRedis();
  if (!redis) return new Response(null, { status: 204 });
  const encoder = new TextEncoder();
  let close = () => {};
  return new Response(
    new ReadableStream({
      start(controller) {
        let ended = false;
        let unsubscribe:(()=>void)|undefined;
        function write(s: string) {
          if (!ended) controller.enqueue(encoder.encode(s));
        }
        const timer = setInterval(() => write(": heartbeat\n\n"), 15000);
        close = () => {
          if (ended) return;
          ended = true;
          clearInterval(timer);
          request.signal.removeEventListener("abort", close);
          unsubscribe?.();
          try {
            controller.close();
          } catch {}
        };
        request.signal.addEventListener("abort", close, { once: true });
        write(": connected\n\n");
        if (request.signal.aborted) close();
        else unsubscribe=subscribeActivity(channel,m=>write("data: "+m+"\n\n"),close);
      },
      cancel() {
        close();
      },
    }),
    {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "private, no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    },
  );
}
