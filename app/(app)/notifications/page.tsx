import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BellOff, BellRing, Boxes, CalendarClock, ClipboardList, Container, Inbox, Siren, Truck, Wallet, type LucideIcon } from "lucide-react";
import { MarkAllReadButton, NotificationList, NotificationsLive, type NotificationSection } from "@/components/notifications/notification-list";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatDayHeading } from "@/lib/format";
import { NOTIFICATION_GROUPS, NOTIFICATION_TYPES, notificationMeta, type NotificationGroup, type NotificationItem } from "@/lib/notification-labels";
import { listNotifications, notificationStats } from "@/lib/notifications";
import { cn } from "@/lib/utils";
import { ScrollNav } from "@/components/scroll-nav";

export const metadata: Metadata = { title: "Notifications" };

const PAGE_SIZE = 25;

const GROUP_ICONS: Record<NotificationGroup, LucideIcon> = {
  orders: ClipboardList,
  delivery: Truck,
  stock: Boxes,
  vehicle: Container,
  payments: Wallet,
};

export default function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  return (
    <Suspense fallback={<NotificationsSkeleton />}>
      <Content searchParams={searchParams} />
    </Suspense>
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
  const [{ items, total }, stats] = await Promise.all([
    listNotifications(user, { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, unreadOnly: show === "unread", group: types }),
    notificationStats(user),
  ]);

  // Totals for the summary tiles and the unread count on each filter.
  const sum = { total: 0, unread: 0, today: 0, attention: 0 };
  const groupUnread = Object.fromEntries(Object.keys(NOTIFICATION_GROUPS).map((g) => [g, 0])) as Record<NotificationGroup, number>;
  for (const s of stats) {
    const meta = notificationMeta(s.type);
    sum.total += s.total;
    sum.unread += s.unread;
    sum.today += s.today;
    if (meta.tone === "danger" || meta.tone === "warning") sum.attention += s.unread;
    groupUnread[meta.group] += s.unread;
  }

  const sections = groupByDay(items);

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

  const groupName = group ? NOTIFICATION_GROUPS[group] : "";
  const filtered = show === "unread" || !!group;

  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader
        eyebrow="Overview"
        title="Notifications"
        description="Alerts about orders, deliveries, stock, vehicle loading and payments that concern you. New ones appear here as they happen. Kept for 90 days."
        actions={
          <>
            <NotificationsLive />
            <MarkAllReadButton unread={sum.unread} />
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={BellRing} label="Unread" value={sum.unread} hint={sum.unread ? "Waiting for you" : "All caught up"} tone="primary" href={href({ show: "unread", group: "", page: 1 })} />
        <StatTile icon={Siren} label="Needs attention" value={sum.attention} hint="Unread warnings and failures" tone={sum.attention ? "danger" : "muted"} href={href({ show: "unread", group: "", page: 1 })} />
        <StatTile icon={CalendarClock} label="Today" value={sum.today} hint="Received since midnight" tone="success" />
        <StatTile icon={Inbox} label="Last 90 days" value={sum.total} hint="Everything kept" tone="muted" />
      </div>

      <Card className="animate-in overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border bg-[var(--surface-muted-bg)] px-4 py-3 sm:px-5 lg:flex-row lg:items-center">
          <nav aria-label="Read state" className="notif-segment inline-flex shrink-0 self-start rounded-lg border border-border bg-surface p-0.5">
            <SegmentLink href={href({ show: "all", page: 1 })} active={show === "all"}>
              All
            </SegmentLink>
            <SegmentLink href={href({ show: "unread", page: 1 })} active={show === "unread"}>
              Unread
              {sum.unread > 0 && <span className="notif-count">{sum.unread > 99 ? "99+" : sum.unread}</span>}
            </SegmentLink>
          </nav>
          <span className="hidden h-6 w-px bg-border lg:block" aria-hidden />
          <ScrollNav current={group} aria-label="Notification type" className="notif-tabs -mx-4 flex gap-1.5 overflow-x-auto px-4 pb-0.5 sm:-mx-5 sm:px-5 lg:mx-0 lg:px-0">
            <GroupChip href={href({ group: "", page: 1 })} active={!group} icon={Inbox} label="Everything" count={sum.unread} />
            {(Object.keys(NOTIFICATION_GROUPS) as NotificationGroup[]).map((g) => (
              <GroupChip key={g} href={href({ group: g, page: 1 })} active={group === g} icon={GROUP_ICONS[g]} label={NOTIFICATION_GROUPS[g]} count={groupUnread[g]} />
            ))}
          </ScrollNav>
        </div>

        {items.length === 0 ? (
          <EmptyState
            icon={BellOff}
            title={show === "unread" ? `No unread${groupName ? ` ${groupName.toLowerCase()}` : ""} notifications` : groupName ? `No ${groupName.toLowerCase()} notifications` : "No notifications yet"}
            description={
              show === "unread"
                ? "You're all caught up."
                : groupName
                  ? "Nothing of this kind in the last 90 days."
                  : "When something needs your attention — a new order, a loading request, a payment to verify — it appears here."
            }
            action={
              filtered ? (
                <Link href="/notifications" className={buttonVariants({ variant: "outline", size: "sm" })}>
                  Show all notifications
                </Link>
              ) : undefined
            }
          />
        ) : (
          <NotificationList sections={sections} />
        )}
      </Card>
      <Pagination page={page} pageSize={PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p })} />
    </div>
  );
}

/** Splits newest-first notifications into "Today", "Yesterday", … sections (Colombo days). */
function groupByDay(items: NotificationItem[], now = new Date()): NotificationSection[] {
  const sections: NotificationSection[] = [];
  for (const item of items) {
    const label = formatDayHeading(item.createdAt, now.getTime());
    const last = sections.at(-1);
    if (last?.label === label) last.items.push(item);
    else sections.push({ label, items: [item] });
  }
  return sections;
}

const TILE_TONES = {
  primary: "bg-primary/12 text-primary",
  success: "bg-success/15 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]",
  danger: "bg-destructive/12 text-destructive",
  muted: "bg-foreground/6 text-subtle",
} as const;

function StatTile({
  icon: Icon,
  label,
  value,
  hint,
  tone,
  href,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  hint: string;
  tone: keyof typeof TILE_TONES;
  href?: string;
}) {
  const body = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-subtle">{label}</span>
        <span className={cn("flex size-8 items-center justify-center rounded-lg", TILE_TONES[tone])} aria-hidden>
          <Icon className="size-4" />
        </span>
      </span>
      <span className="text-2xl font-bold tracking-tight tabular-nums">{value.toLocaleString("en-US")}</span>
      <span className="truncate text-xs text-subtle">{hint}</span>
    </>
  );
  const cls = "notif-tile surface grid gap-1.5 rounded-xl p-4";
  return href ? (
    <Link href={href} className={cn(cls, "notif-tile-link")} data-tone={tone}>
      {body}
    </Link>
  ) : (
    <div className={cls} data-tone={tone}>
      {body}
    </div>
  );
}

function SegmentLink({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-md px-3.5 text-sm font-semibold transition-colors",
        active ? "bg-foreground text-background shadow-sm" : "text-subtle hover:bg-accent hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}

function GroupChip({ href, active, icon: Icon, label, count }: { href: string; active: boolean; icon: LucideIcon; label: string; count: number }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "notif-chip inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold whitespace-nowrap transition-colors",
        active ? "border-primary/40 bg-primary/10 text-primary" : "border-border bg-surface text-foreground/80 hover:border-primary/30 hover:bg-accent",
      )}
    >
      <Icon className="size-4" aria-hidden />
      {label}
      {count > 0 && (
        <span className="notif-count" aria-label={`${count} unread`}>
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}

function NotificationsSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader eyebrow="Overview" title="Notifications" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[104px] rounded-xl" />
        ))}
      </div>
      <TableSkeleton rows={8} />
    </div>
  );
}
