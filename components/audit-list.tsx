import type { CSSProperties } from "react";
import {
  CircleAlert,
  ClipboardList,
  MapPin,
  Store,
  CircleX,
  PackageMinus,
  Truck,
  Warehouse,
  FolderTree,
  ImageIcon,
  Package,
  Tag,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Settings,
  ShieldCheck,
  UserPlus,
  UserRound,
  Monitor,
  Globe,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import type { AuditLog } from "@/lib/db/schema";
import { auditActionLabel } from "@/lib/audit";
import { ROLE_INFO } from "@/lib/auth/permissions";
import { describeDevice, formatDateTime, formatDayHeading, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

function iconFor(action: string): { icon: LucideIcon; tone: string } {
  if (action === "auth.login") return { icon: LogIn, tone: "text-success bg-success/14" };
  if (action === "auth.logout") return { icon: LogOut, tone: "text-subtle bg-foreground/6" };
  if (action === "auth.login_failed") return { icon: CircleAlert, tone: "text-destructive bg-destructive/12" };
  if (action === "auth.locked") return { icon: Lock, tone: "text-destructive bg-destructive/12" };
  if (action.includes("password")) return { icon: KeyRound, tone: "text-primary bg-primary/12" };
  if (action === "user.create") return { icon: UserPlus, tone: "text-primary bg-primary/12" };
  if (action.startsWith("user.")) return { icon: ShieldCheck, tone: "text-primary bg-primary/12" };
  if (action.startsWith("role.")) return { icon: SlidersHorizontal, tone: "text-[var(--chart-3)] bg-[var(--chart-3)]/18" };
  if (action === "product.price_change") return { icon: Tag, tone: "text-[var(--chart-5)] bg-[var(--chart-5)]/12" };
  if (action.startsWith("product.image")) return { icon: ImageIcon, tone: "text-primary bg-primary/12" };
  if (action.startsWith("product.")) return { icon: Package, tone: "text-[var(--chart-4)] bg-[var(--chart-4)]/14" };
  if (action.startsWith("category.")) return { icon: FolderTree, tone: "text-[var(--chart-4)] bg-[var(--chart-4)]/14" };
  if (action === "inventory.receipt_post") return { icon: Truck, tone: "text-success bg-success/14" };
  if (action.startsWith("inventory.damage")) return { icon: PackageMinus, tone: "text-destructive bg-destructive/12" };
  if (action === "inventory.adjustment_reject") return { icon: CircleX, tone: "text-destructive bg-destructive/12" };
  if (action.startsWith("inventory.")) return { icon: Warehouse, tone: "text-primary bg-primary/12" };
  if (action === "order.cancel") return { icon: CircleX, tone: "text-destructive bg-destructive/12" };
  if (action.startsWith("order.")) return { icon: ClipboardList, tone: "text-primary bg-primary/12" };
  if (action.startsWith("customer.")) return { icon: Store, tone: "text-[var(--chart-2)] bg-[var(--chart-2)]/14" };
  if (action.startsWith("area.")) return { icon: MapPin, tone: "text-[var(--chart-2)] bg-[var(--chart-2)]/14" };
  if (action.startsWith("employee.")) return { icon: UserRound, tone: "text-[var(--chart-2)] bg-[var(--chart-2)]/14" };
  return { icon: Settings, tone: "text-subtle bg-foreground/6" };
}

function MetadataDetails({ entry }: { entry: AuditLog }) {
  const changes = entry.metadata?.changes as Record<string, { from: unknown; to: unknown }> | undefined;
  const rest = entry.metadata ? Object.entries(entry.metadata).filter(([k]) => k !== "changes") : [];
  if (!changes && rest.length === 0 && !entry.userAgent) return null;

  return (
    <details className="group mt-2 text-xs">
      <summary className="aud-summary cursor-pointer font-semibold text-primary select-none">Details</summary>
      <div className="aud-details mt-2 grid gap-2 rounded-xl p-3">
        {changes && Object.keys(changes).length > 0 && (
          <dl className="grid gap-1">
            {Object.entries(changes).map(([field, { from, to }]) => (
              <div key={field} className="aud-change">
                <dt className="font-semibold">{field}</dt>
                <dd className="flex flex-wrap items-center gap-1.5 break-all">
                  <span className="aud-from">{String(from ?? "—")}</span>
                  <span aria-hidden className="text-subtle">→</span>
                  <span className="aud-to">{String(to ?? "—")}</span>
                </dd>
              </div>
            ))}
          </dl>
        )}
        {rest.length > 0 && (
          <dl className="grid gap-1">
            {rest.map(([k, v]) => (
              <div key={k} className="flex flex-wrap gap-x-2">
                <dt className="font-semibold">{k}:</dt>
                <dd className="break-all text-subtle">{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-subtle">
          <span className="inline-flex items-center gap-1">
            <Monitor className="size-3" aria-hidden /> {describeDevice(entry.userAgent)}
          </span>
          {entry.ipAddress && (
            <span className="inline-flex items-center gap-1 font-mono">
              <Globe className="size-3" aria-hidden /> {entry.ipAddress}
            </span>
          )}
        </p>
      </div>
    </details>
  );
}

const ALERTS = new Set(["auth.login_failed", "auth.locked"]);

/**
 * Audit entries. `byDay` adds "Today / Yesterday / date" headers; `now` shows relative times
 * ("5 minutes ago", exact time on hover). Both are optional so smaller lists stay as they were.
 */
export function AuditList({ entries, compact, byDay, now }: { entries: AuditLog[]; compact?: boolean; byDay?: boolean; now?: number }) {
  const rows: ({ kind: "day"; label: string; count: number } | { kind: "entry"; entry: AuditLog; i: number })[] = [];
  let lastDay = "";
  entries.forEach((entry, i) => {
    if (byDay && now != null) {
      const label = formatDayHeading(entry.createdAt, now);
      if (label !== lastDay) {
        rows.push({ kind: "day", label, count: entries.filter((e) => formatDayHeading(e.createdAt, now) === label).length });
        lastDay = label;
      }
    }
    rows.push({ kind: "entry", entry, i });
  });

  return (
    <ol className={cn("aud-list", !compact && "divide-y divide-border")}>
      {rows.map((row) => {
        if (row.kind === "day")
          return (
            <li key={`day-${row.label}`} className="aud-day px-5 py-2 text-[11px] font-semibold tracking-[0.08em] text-subtle uppercase sm:px-6">
              {row.label} <span className="font-medium tracking-normal normal-case">· {row.count} event{row.count === 1 ? "" : "s"}</span>
            </li>
          );
        const { entry, i } = row;
        const { icon: Icon, tone } = iconFor(entry.action);
        const alert = ALERTS.has(entry.action);
        return (
          <li
            key={entry.id}
            className={cn("aud-item flex gap-3.5", compact ? "py-3" : "px-5 py-4 sm:px-6")}
            data-alert={alert ? "" : undefined}
            style={{ "--i": i } as CSSProperties}
          >
            <span className={cn("aud-icon mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl", tone)}>
              <Icon className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <p className="text-sm font-semibold">{entry.summary}</p>
                <time dateTime={entry.createdAt.toISOString()} title={formatDateTime(entry.createdAt)} className="text-xs whitespace-nowrap text-subtle">
                  {now != null ? formatRelative(entry.createdAt, now) : formatDateTime(entry.createdAt)}
                </time>
              </div>
              {compact ? (
                <p className="text-xs text-subtle">
                  {auditActionLabel(entry.action)}
                  {entry.actorName ? ` · by ${entry.actorName}` : ""}
                  {entry.actorRole ? ` (${ROLE_INFO[entry.actorRole].label})` : ""}
                </p>
              ) : (
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-subtle">
                  <span className="aud-action" data-alert={alert ? "" : undefined}>
                    {auditActionLabel(entry.action)}
                  </span>
                  {entry.actorName ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Avatar name={entry.actorName} className="size-5 text-[8px]" />
                      <span className="font-medium text-foreground">{entry.actorName}</span>
                      {entry.actorRole && (
                        <span className="emp-role" data-access={entry.actorRole}>
                          {ROLE_INFO[entry.actorRole].label}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span>System</span>
                  )}
                  {entry.ipAddress && <span className="font-mono">· {entry.ipAddress}</span>}
                </p>
              )}
              {!compact && <MetadataDetails entry={entry} />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
