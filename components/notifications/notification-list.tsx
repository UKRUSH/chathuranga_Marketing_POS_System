"use client";

import { useEffect, useRef, useState, useTransition, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { Check, CheckCheck, ChevronRight, UserRound } from "lucide-react";
import { markAllNotificationsRead, markNotificationsRead } from "@/app/(app)/notifications/actions";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { notificationMeta, type NotificationItem } from "@/lib/notification-labels";
import { cn } from "@/lib/utils";
import { NOTIFICATION_EVENT } from "./notification-bell";
import { NotificationIcon, TimeAgo } from "./notification-visuals";

export type NotificationSection = { label: string; items: NotificationItem[] };

const BADGE: Record<"primary" | "success" | "warning" | "danger", BadgeVariant> = {
  primary: "default",
  success: "success",
  warning: "warning",
  danger: "destructive",
};

/** The notification centre list, grouped by day: open (marks read) or mark one read. */
export function NotificationList({ sections }: { sections: NotificationSection[] }) {
  const router = useRouter();
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const isRead = (i: NotificationItem) => i.read || readIds.has(i.id);

  const markRead = (item: NotificationItem) => {
    setReadIds((s) => new Set(s).add(item.id));
    void markNotificationsRead([item.id]).then(() => router.refresh());
  };

  const open = (item: NotificationItem) => {
    if (!isRead(item)) {
      setReadIds((s) => new Set(s).add(item.id));
      void markNotificationsRead([item.id]);
    }
    if (item.href) router.push(item.href);
  };

  const offsets = sections.map((_, i) => sections.slice(0, i).reduce((n, s) => n + s.items.length, 0));
  return (
    <div>
      {sections.map((section, sectionIndex) => {
        const unreadHere = section.items.filter((i) => !isRead(i)).length;
        return (
          <section key={section.label} aria-label={section.label}>
            <h2 className="notif-day flex items-center gap-2 border-b border-border px-4 py-2 text-[11px] font-semibold tracking-[0.08em] text-subtle uppercase sm:px-5">
              {section.label}
              <span className="font-medium tracking-normal normal-case">
                · {section.items.length}
                {unreadHere ? `, ${unreadHere} unread` : ""}
              </span>
            </h2>
            <ul className="divide-y divide-border">
              {section.items.map((item, itemIndex) => {
                const read = isRead(item);
                const meta = notificationMeta(item.type);
                return (
                  <li
                    key={item.id}
                    className="notif-row group relative flex items-stretch"
                    data-unread={read ? undefined : ""}
                    data-tone={meta.tone}
                    style={{ "--i": offsets[sectionIndex] + itemIndex } as CSSProperties}
                  >
                    <button
                      type="button"
                      onClick={() => open(item)}
                      className="flex min-w-0 flex-1 items-start gap-3.5 py-4 pr-2 pl-4 text-left outline-none focus-visible:bg-accent/60 sm:pl-5"
                    >
                      <NotificationIcon type={item.type} />
                      <span className="grid min-w-0 flex-1 gap-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className={cn("text-sm leading-snug", read ? "font-medium text-foreground/85" : "font-semibold")}>{item.title}</span>
                          <Badge variant={BADGE[meta.tone]} className="text-[10.5px]">
                            {meta.label}
                          </Badge>
                        </span>
                        {item.body && <span className="line-clamp-2 text-sm leading-relaxed text-subtle">{item.body}</span>}
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-subtle">
                          <TimeAgo value={item.createdAt} />
                          {item.actorName && (
                            <>
                              <span aria-hidden>·</span>
                              <span className="inline-flex items-center gap-1">
                                <UserRound className="size-3" aria-hidden />
                                {item.actorName}
                              </span>
                            </>
                          )}
                        </span>
                      </span>
                      {item.href && <ChevronRight className="notif-chevron mt-2 size-4 shrink-0 text-subtle" aria-hidden />}
                    </button>
                    <div className="flex w-12 shrink-0 items-start justify-center pt-3.5 pr-2 sm:pr-3">
                      {read ? (
                        <span className="sr-only">Read</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => markRead(item)}
                          title="Mark as read"
                          aria-label={`Mark "${item.title}" as read`}
                          className="notif-mark relative flex size-8 items-center justify-center rounded-lg text-subtle transition-colors hover:bg-accent hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/35 focus-visible:outline-none"
                        >
                          <span className="notif-dot size-2.5 rounded-full bg-primary" aria-hidden />
                          <Check className="notif-check absolute size-4" aria-hidden />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** "Mark all read" for the page header. */
export function MarkAllReadButton({ unread }: { unread: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  if (!unread) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          await markAllNotificationsRead();
          router.refresh();
        })
      }
    >
      <CheckCheck /> {pending ? "Marking…" : "Mark all read"}
    </Button>
  );
}

/** Refreshes the page when the bell receives a new notification, and shows that it's live. */
export function NotificationsLive() {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const refresh = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => router.refresh(), 600);
    };
    window.addEventListener(NOTIFICATION_EVENT, refresh);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener(NOTIFICATION_EVENT, refresh);
    };
  }, [router]);
  return (
    <span className="inline-flex h-8 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-subtle">
      <span className="relative flex size-2" aria-hidden>
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-success/60 motion-reduce:hidden" />
        <span className="relative inline-flex size-2 rounded-full bg-success" />
      </span>
      Live
    </span>
  );
}
