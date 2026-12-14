import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BellOff } from "lucide-react";
import { NotificationList } from "@/components/notifications/notification-list";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { TableSkeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { firstParam, parsePage } from "@/lib/data/search";
import { NOTIFICATION_GROUPS, NOTIFICATION_TYPES, type NotificationGroup } from "@/lib/notification-labels";
import { listNotifications, unreadCount } from "@/lib/notifications";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Notifications" };

const PAGE_SIZE = 25;

export default function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader
        eyebrow="Overview"
        title="Notifications"
        description="Alerts about orders, deliveries, stock, vehicle loading and payments that concern you. New ones also pop up while you work. Kept for 90 days."
      />
      <Suspense fallback={<TableSkeleton rows={8} />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Content({ searchParams }: Pick<PageProps<"/notifications">, "searchParams">) {
  const user = await requireUser();
  const sp = await searchParams;
  const show = firstParam(sp.show) === "unread" ? "unread" : "all";
  const groupParam = firstParam(sp.group);
  const group = groupParam && groupParam in NOTIFICATION_GROUPS ? (groupParam as NotificationGroup) : "";
  const page = parsePage(sp.page);
  const types = group ? Object.entries(NOTIFICATION_TYPES).filter(([, m]) => m.group === group).map(([t]) => t) : undefined;
  const [{ items, total }, unread] = await Promise.all([
    listNotifications(user, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, unreadOnly: show === "unread", group: types }),
    unreadCount(user),
  ]);

  const href = (next: { show?: string; group?: string; page?: number }) => {
    const params = new URLSearchParams();
    const s = next.show ?? show;
    const g = next.group ?? group;
    if (s === "unread") params.set("show", "unread");
    if (g) params.set("group", g);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const q = params.toString();
    return `/notifications${q ? `?${q}` : ""}`;
  };
  const chip = (active: boolean) =>
    cn("rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors", active ? "border-foreground bg-foreground text-background" : "border-border bg-surface hover:bg-accent");

  return (
    <div className="grid grid-cols-1 gap-4">
      <nav aria-label="Filter notifications" className="flex flex-wrap items-center gap-2">
        <Link href={href({ show: "all", page: 1 })} className={chip(show === "all")}>
          All
        </Link>
        <Link href={href({ show: "unread", page: 1 })} className={chip(show === "unread")}>
          Unread{unread ? ` (${unread})` : ""}
        </Link>
        <span className="mx-1 h-6 w-px bg-border" aria-hidden />
        <Link href={href({ group: "", page: 1 })} className={chip(!group)}>
          Everything
        </Link>
        {(Object.keys(NOTIFICATION_GROUPS) as NotificationGroup[]).map((g) => (
          <Link key={g} href={href({ group: g, page: 1 })} className={chip(group === g)}>
            {NOTIFICATION_GROUPS[g]}
          </Link>
        ))}
      </nav>
      <Card className="animate-in overflow-hidden">
        {items.length === 0 ? (
          <EmptyState
            icon={BellOff}
            title={show === "unread" ? "No unread notifications" : "No notifications yet"}
            description={show === "unread" ? "You're all caught up." : "When something needs your attention — a new order, a loading request, a payment to verify — it appears here."}
          />
        ) : (
          <NotificationList items={items} unread={unread} />
        )}
      </Card>
      <Pagination page={page} pageSize={PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p })} />
    </div>
  );
}
