import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/dal";
import { notificationsSince, subscribeLive, unreadCount } from "@/lib/notifications";

/**
 * Server-Sent Events: pushes this user's new notifications and unread count as they happen.
 *
 * - Reads the database only when there is something to read: once on connect, then when the
 *   process-wide live hub (lib/notifications.ts) wakes it — straight after a change meant for
 *   this user commits here, or when the hub sees a newer notification from another instance.
 *   No per-tab polling.
 * - Sends a heartbeat every 20 seconds so proxies keep the connection open.
 * - Closes itself after 5 minutes with a "bye" event; the browser reconnects at once with a
 *   fresh `since`, so a long-lived tab never relies on one connection.
 */

const LIFETIME_MS = 5 * 60 * 1000;
const HEARTBEAT_MS = 20 * 1000;
/** Re-read a little before `since`: a transaction may commit just after a newer one was seen. */
const OVERLAP_MS = 10 * 1000;

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (user?.outletOnly || !user || user.mustChangePassword) return new Response("Unauthorized", { status: 401 });

  const sinceParam = Date.parse(request.nextUrl.searchParams.get("since") ?? "");
  // Never replay more than a day, whatever the client sends.
  let since = new Date(Number.isFinite(sinceParam) ? Math.max(sinceParam, Date.now() - 86_400_000) : Date.now());
  const seen = new Set<string>();
  const encoder = new TextEncoder();
  let stop = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let busy = false;
      let again = false;
      let lastCount = -1;
      const timers: ReturnType<typeof setTimeout>[] = [];

      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          stop();
        }
      };

      const check = async () => {
        if (closed) return;
        if (busy) {
          again = true;
          return;
        }
        busy = true;
        try {
          const items = await notificationsSince(user, new Date(since.getTime() - OVERLAP_MS));
          const fresh = items.filter((i) => !seen.has(i.id) && Date.parse(i.createdAt) > since.getTime() - OVERLAP_MS);
          // Oldest first, so the client stacks them in order.
          for (const item of fresh.reverse()) {
            seen.add(item.id);
            send("notification", item);
          }
          if (items.length) since = new Date(Math.max(since.getTime(), ...items.map((i) => Date.parse(i.createdAt))));
          const count = await unreadCount(user);
          if (count !== lastCount || fresh.length) send("unread", { count });
          lastCount = count;
        } catch {
          // Database busy or restarting: the next poll tries again.
        } finally {
          busy = false;
          if (again) {
            again = false;
            void check();
          }
        }
      };

      // A burst of changes (e.g. one action notifying several roles) becomes one read, plus a
      // follow-up for a transaction that commits a moment later.
      let pending: ReturnType<typeof setTimeout> | undefined;
      const onChange = () => {
        if (pending) return;
        pending = setTimeout(() => {
          pending = undefined;
          void check();
          timers.push(setTimeout(() => void check(), 1500));
        }, 150);
      };

      stop = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        clearTimeout(pending);
        clearInterval(heartbeat);
        clearTimeout(end);
        timers.forEach(clearTimeout);
        try {
          controller.close();
        } catch {}
      };

      controller.enqueue(encoder.encode("retry: 5000\n\n"));
      const unsubscribe = subscribeLive({ userId: user.id, role: user.role, since: () => since.getTime(), wake: onChange });
      const heartbeat = setInterval(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(": ping\n\n"));
          } catch {
            stop();
          }
        }
      }, HEARTBEAT_MS);
      const end = setTimeout(() => {
        send("bye", {});
        stop();
      }, LIFETIME_MS);
      request.signal.addEventListener("abort", () => stop());
      void check();
    },
    cancel() {
      stop();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
