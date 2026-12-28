import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/dal";
import { onDataChange, lastDataChangeAt } from "@/lib/live-changes";
import { mayHaveMissed, notificationsSince, subscribeLive, unreadCount } from "@/lib/notifications";

/**
 * Server-Sent Events: pushes this user's new notifications and unread count as they happen.
 *
 * - Reads the database only when there is something to read: once on connect, then when the
 *   process-wide live hub (lib/notifications.ts) wakes it — straight after a change meant for
 *   this user commits here, or when the hub sees a newer notification from another instance.
 *   No per-tab polling. A reconnect that can't have missed anything skips even the first read.
 * - Sends `change` (the data domains) whenever a Server Action changes data here, so pages such
 *   as the dashboard refresh only when something changed — no database read for this.
 *   `?changes=<ms>` (from the last `hello` / `change`) replays one `change` when something
 *   changed while the tab was disconnected.
 * - Sends a heartbeat (a comment, no database) every 20 seconds so proxies keep the connection open.
 * - Closes itself after 14 minutes with a "bye" event (under common proxy limits); the browser
 *   reconnects at once with a fresh `since`.
 */

const LIFETIME_MS = 14 * 60 * 1000;
/** Changes in a burst (one action touching several domains) become one `change` event. */
const CHANGE_DEBOUNCE_MS = 400;
const HEARTBEAT_MS = 20 * 1000;
/** Re-read a little before `since`: a transaction may commit just after a newer one was seen. */
const OVERLAP_MS = 10 * 1000;

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (user?.outletOnly || !user || user.mustChangePassword) return new Response("Unauthorized", { status: 401 });

  const sinceParam = Date.parse(request.nextUrl.searchParams.get("since") ?? "");
  // Never replay more than a day, whatever the client sends.
  let since = new Date(Number.isFinite(sinceParam) ? Math.max(sinceParam, Date.now() - 86_400_000) : Date.now());
  const changesParam = Number(request.nextUrl.searchParams.get("changes") ?? "");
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
        clearTimeout(changeTimer);
        stopChanges();
        clearInterval(heartbeat);
        clearTimeout(end);
        timers.forEach(clearTimeout);
        try {
          controller.close();
        } catch {}
      };

      // Data changes → one `change` event per burst, with every domain that changed.
      const changed = new Set<string>();
      let changeTimer: ReturnType<typeof setTimeout> | undefined;
      const stopChanges = onDataChange((domains) => {
        domains.forEach((d) => changed.add(d));
        changeTimer ??= setTimeout(() => {
          changeTimer = undefined;
          send("change", { domains: [...changed], at: Date.now() });
          changed.clear();
        }, CHANGE_DEBOUNCE_MS);
      });

      controller.enqueue(encoder.encode("retry: 5000\n\n"));
      send("hello", { at: Date.now() });
      if (Number.isFinite(changesParam) && changesParam > 0 && lastDataChangeAt() > changesParam) {
        send("change", { domains: [], at: Date.now() });
      }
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
      // Nothing new since this tab last looked (it reconnected): no need to read anything now.
      if (!Number.isFinite(sinceParam) || mayHaveMissed(sinceParam)) void check();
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
