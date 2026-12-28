"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { markAllNotificationsRead, markNotificationsRead } from "@/app/(app)/notifications/actions";
import type { NotificationItem } from "@/lib/notification-labels";
import { cn } from "@/lib/utils";
import { NotificationIcon, TimeAgo } from "./notification-visuals";

/** Fired on window for every new notification, so pages (the dashboard) can refresh live. */
export const NOTIFICATION_EVENT = "cms:notification";
/** Fired on window when data changed on the server (`detail.domains`), so pages refresh only then. */
export const DATA_CHANGE_EVENT = "cms:data-change";

/** A tab in the background this long closes its live connection; it reconnects and catches up when shown. */
const HIDDEN_CLOSE_MS = 60_000;

const KEEP = 15;

/**
 * Header bell: unread count, the latest notifications, and a live connection (Server-Sent
 * Events) that adds new ones as they happen and pops up a toast.
 */
export function NotificationBell({ initialItems, initialUnread, since }: { initialItems: NotificationItem[]; initialUnread: number; since: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState(initialItems);
  const [unread, setUnread] = useState(initialUnread);
  const [live, setLive] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const known = useRef(new Set(initialItems.map((i) => i.id)));
  const latest = useRef(initialItems[0]?.createdAt ?? since);
  /** Server time of the last `hello` / `change`, so a reconnect can ask "did anything change since?". */
  const changesSeen = useRef(0);

  // A fresh server render (navigation, refresh) brings fresh numbers.
  const [prev, setPrev] = useState({ initialItems, initialUnread });
  if (prev.initialItems !== initialItems || prev.initialUnread !== initialUnread) {
    setPrev({ initialItems, initialUnread });
    setUnread(initialUnread);
    setItems((current) => {
      const byId = new Map(current.map((i) => [i.id, i]));
      for (const i of initialItems) byId.set(i.id, i);
      return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, KEEP);
    });
  }

  const openItem = useCallback(
    (item: NotificationItem) => {
      setOpen(false);
      if (!item.read) {
        setItems((list) => list.map((i) => (i.id === item.id ? { ...i, read: true } : i)));
        setUnread((n) => Math.max(0, n - 1));
        void markNotificationsRead([item.id]).then((n) => n != null && setUnread(n));
      }
      if (item.href) router.push(item.href);
    },
    [router],
  );

  // Live connection.
  useEffect(() => {
    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const disconnect = () => {
      clearTimeout(retry);
      source?.close();
      source = null;
      setLive(false);
    };

    const connect = () => {
      if (stopped || source) return;
      const changes = changesSeen.current ? `&changes=${changesSeen.current}` : "";
      source = new EventSource(`/api/notifications/stream?since=${encodeURIComponent(latest.current)}${changes}`);
      source.onopen = () => setLive(true);
      source.addEventListener("notification", (e) => {
        const item = JSON.parse((e as MessageEvent).data) as NotificationItem;
        if (item.createdAt > latest.current) latest.current = item.createdAt;
        if (known.current.has(item.id)) return;
        known.current.add(item.id);
        setItems((list) => [item, ...list.filter((i) => i.id !== item.id)].slice(0, KEEP));
        toast(item.title, {
          description: item.body ?? undefined,
          action: item.href ? { label: "Open", onClick: () => openItem(item) } : undefined,
        });
        window.dispatchEvent(new CustomEvent(NOTIFICATION_EVENT, { detail: item }));
      });
      source.addEventListener("unread", (e) => setUnread((JSON.parse((e as MessageEvent).data) as { count: number }).count));
      source.addEventListener("hello", (e) => {
        changesSeen.current ||= (JSON.parse((e as MessageEvent).data) as { at: number }).at;
      });
      source.addEventListener("change", (e) => {
        const data = JSON.parse((e as MessageEvent).data) as { domains: string[]; at: number };
        changesSeen.current = Math.max(changesSeen.current, data.at);
        window.dispatchEvent(new CustomEvent(DATA_CHANGE_EVENT, { detail: data }));
      });
      // The server ends each connection after a few minutes: reconnect with a fresh `since`.
      source.addEventListener("bye", () => {
        source?.close();
        source = null;
        connect();
      });
      source.onerror = () => {
        setLive(false);
        if (source?.readyState === EventSource.CLOSED) {
          // Signed out or server restarting: try again a little later.
          source = null;
          retry = setTimeout(connect, 15_000);
        }
      };
    };

    // Background tabs don't hold a connection (or make the server read anything) for long.
    const onVisibility = () => {
      clearTimeout(hiddenTimer);
      if (document.visibilityState === "hidden") hiddenTimer = setTimeout(disconnect, HIDDEN_CLOSE_MS);
      else connect();
    };
    document.addEventListener("visibilitychange", onVisibility);
    connect();
    if (document.visibilityState === "hidden") hiddenTimer = setTimeout(disconnect, HIDDEN_CLOSE_MS);
    return () => {
      stopped = true;
      clearTimeout(hiddenTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      disconnect();
    };
  }, [openItem]);

  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const readAll = () => {
    setItems((list) => list.map((i) => ({ ...i, read: true })));
    setUnread(0);
    void markAllNotificationsRead();
  };

  const label = unread > 99 ? "99+" : String(unread);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        data-live={live ? "1" : "0"}
        className="relative flex size-10 items-center justify-center rounded-lg text-subtle transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
      >
        <Bell className="size-5" aria-hidden />
        {unread > 0 && (
          <span
            data-testid="unread-count"
            className="absolute top-1 right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-destructive px-1 text-[10.5px] leading-none font-bold text-white tabular-nums ring-2 ring-surface"
          >
            {label}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="surface-raised animate-in z-50 grid max-h-[min(34rem,calc(100dvh-5rem))] grid-rows-[auto_1fr_auto] overflow-hidden rounded-xl max-sm:fixed max-sm:inset-x-3 max-sm:top-[4.25rem] sm:absolute sm:right-0 sm:mt-2 sm:w-[24rem]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <p className="text-sm font-bold">
              Notifications {unread > 0 && <span className="font-semibold text-subtle">· {unread} unread</span>}
            </p>
            {unread > 0 && (
              <button type="button" onClick={readAll} className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/10">
                <CheckCheck className="size-3.5" aria-hidden /> Mark all read
              </button>
            )}
          </div>
          <div className="overflow-y-auto">
            {items.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-subtle">You&apos;re all caught up.</p>
            ) : (
              <ul className="divide-y divide-border">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => openItem(item)}
                      className={cn("flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/60", !item.read && "bg-primary/[0.05]")}
                    >
                      <NotificationIcon type={item.type} />
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className={cn("text-sm leading-snug", item.read ? "font-medium" : "font-semibold")}>{item.title}</span>
                        {item.body && <span className="line-clamp-2 text-xs text-subtle">{item.body}</span>}
                        <TimeAgo value={item.createdAt} className="text-[11px] text-subtle" />
                      </span>
                      {!item.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Link href="/notifications" onClick={() => setOpen(false)} className="border-t border-border px-4 py-2.5 text-center text-sm font-semibold text-primary hover:bg-accent/60">
            See all notifications
          </Link>
        </div>
      )}
    </div>
  );
}
