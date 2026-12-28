"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { DATA_CHANGE_EVENT, NOTIFICATION_EVENT } from "@/components/notifications/notification-bell";

/**
 * Keeps the dashboard current without polling: it re-renders only when the server says data
 * changed (a `change` on the live stream, or a new notification). No timer — an idle dashboard
 * sends the server and the database nothing. A tab that was in the background gets the change
 * it missed when its live connection comes back.
 */
export function LiveRefresh({ renderedAt }: { renderedAt: string }) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const refresh = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => router.refresh(), 800);
    };
    window.addEventListener(NOTIFICATION_EVENT, refresh);
    window.addEventListener(DATA_CHANGE_EVENT, refresh);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener(NOTIFICATION_EVENT, refresh);
      window.removeEventListener(DATA_CHANGE_EVENT, refresh);
    };
  }, [router]);

  return (
    <p className="flex items-center gap-2 text-xs text-subtle" aria-live="polite">
      <span className="relative flex size-2" aria-hidden>
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-success/60 motion-reduce:hidden" />
        <span className="relative inline-flex size-2 rounded-full bg-success" />
      </span>
      Live · updated {renderedAt}
    </p>
  );
}
