"use client";

import { useEffect, useState } from "react";
import {
  Banknote,
  Bell,
  ClipboardList,
  CreditCard,
  PackageCheck,
  PackageX,
  ScanSearch,
  ShieldAlert,
  Truck,
  TriangleAlert,
  Undo2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { formatDateTime, formatRelative } from "@/lib/format";
import { notificationMeta } from "@/lib/notification-labels";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  "order.new": ClipboardList,
  "delivery.assigned": Truck,
  "delivery.completed": PackageCheck,
  "delivery.failed": PackageX,
  "stock.low": TriangleAlert,
  "stock.out": PackageX,
  "adjustment.pending": ScanSearch,
  "loading.requested": Truck,
  "loading.approved": Truck,
  "loading.rejected": Truck,
  "return.declared": Undo2,
  "discrepancy.recorded": ShieldAlert,
  "payment.received": Banknote,
  "payment.pending": CreditCard,
  "payment.verified": CreditCard,
  "payment.rejected": CreditCard,
  "handover.submitted": Wallet,
  "handover.confirmed": Wallet,
};

const TONES = {
  primary: "bg-primary/12 text-primary",
  success: "bg-success/15 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]",
  warning: "bg-warning/20 text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]",
  danger: "bg-destructive/12 text-destructive",
} as const;

export function NotificationIcon({ type, className }: { type: string; className?: string }) {
  const Icon = ICONS[type] ?? Bell;
  return (
    <span className={cn("notif-icon flex size-9 shrink-0 items-center justify-center rounded-xl", TONES[notificationMeta(type).tone], className)} aria-hidden>
      <Icon className="size-4" />
    </span>
  );
}

/** Exact time on the server and first paint (no hydration mismatch), then "5 minutes ago". */
export function TimeAgo({ value, className }: { value: string; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  return (
    <time dateTime={value} title={formatDateTime(value)} className={className}>
      {now == null ? formatDateTime(value) : formatRelative(value, now)}
    </time>
  );
}
