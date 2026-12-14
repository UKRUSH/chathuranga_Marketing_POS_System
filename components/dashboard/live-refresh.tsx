"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { NOTIFICATION_EVENT } from "@/components/notifications/notification-bell";

/**
 * Keeps the dashboard current: refreshes its figures when a notification arrives (something
 * changed) and every minute while the tab is visible.
 */
export function LiveRefresh({ renderedAt }: { renderedAt: string }) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const refresh = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => router.refresh(), 800);
    };
    const onVisible = () => document.visibilityState === "visible" && refresh();
    const id = setInterval(() => document.visibilityState === "visible" && router.refresh(), 60_000);
    window.addEventListener(NOTIFICATION_EVENT, refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      clearTimeout(timer.current);
      window.removeEventListener(NOTIFICATION_EVENT, refresh);
      document.removeEventListener("visibilitychange", onVisible);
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
