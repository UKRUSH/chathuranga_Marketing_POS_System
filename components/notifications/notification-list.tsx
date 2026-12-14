"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, ChevronRight } from "lucide-react";
import { markAllNotificationsRead, markNotificationsRead } from "@/app/(app)/notifications/actions";
import { Button } from "@/components/ui/button";
import { notificationMeta, type NotificationItem } from "@/lib/notification-labels";
import { cn } from "@/lib/utils";
import { NotificationIcon, TimeAgo } from "./notification-visuals";

/** The notification centre list: open (marks read), mark all read. */
export function NotificationList({ items, unread }: { items: NotificationItem[]; unread: number }) {
  const router = useRouter();
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();
  const isRead = (i: NotificationItem) => i.read || readIds.has(i.id);

  const open = (item: NotificationItem) => {
    if (!isRead(item)) {
      setReadIds((s) => new Set(s).add(item.id));
      void markNotificationsRead([item.id]);
    }
    if (item.href) router.push(item.href);
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
        <p className="text-sm text-subtle">{unread ? `${unread} unread` : "Everything is read"}</p>
        {unread > 0 && (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                await markAllNotificationsRead();
                setReadIds(new Set(items.map((i) => i.id)));
                router.refresh();
              })
            }
          >
            <CheckCheck /> Mark all read
          </Button>
        )}
      </div>
      <ul className="divide-y divide-border">
        {items.map((item) => {
          const read = isRead(item);
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => open(item)}
                className={cn("flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-accent/60 sm:px-5", !read && "bg-primary/[0.05]")}
              >
                <NotificationIcon type={item.type} />
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className={cn("text-sm", read ? "font-medium" : "font-semibold")}>{item.title}</span>
                    <span className="text-[11px] font-semibold tracking-wide text-subtle uppercase">{notificationMeta(item.type).label}</span>
                  </span>
                  {item.body && <span className="text-sm text-subtle">{item.body}</span>}
                  <span className="text-xs text-subtle">
                    <TimeAgo value={item.createdAt} />
                    {item.actorName ? ` · by ${item.actorName}` : ""}
                  </span>
                </span>
                {!read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                {item.href && <ChevronRight className="mt-1 size-4 shrink-0 text-subtle" aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
