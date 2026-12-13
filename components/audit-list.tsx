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
  type LucideIcon,
} from "lucide-react";
import type { AuditLog } from "@/lib/db/schema";
import { auditActionLabel } from "@/lib/audit";
import { ROLE_INFO } from "@/lib/auth/permissions";
import { describeDevice, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

function iconFor(action: string): { icon: LucideIcon; tone: string } {
  if (action === "auth.login") return { icon: LogIn, tone: "text-success bg-success/14" };
  if (action === "auth.logout") return { icon: LogOut, tone: "text-subtle bg-foreground/6" };
  if (action === "auth.login_failed") return { icon: CircleAlert, tone: "text-destructive bg-destructive/12" };
  if (action === "auth.locked") return { icon: Lock, tone: "text-destructive bg-destructive/12" };
  if (action.includes("password")) return { icon: KeyRound, tone: "text-primary bg-primary/12" };
  if (action === "user.create") return { icon: UserPlus, tone: "text-primary bg-primary/12" };
  if (action.startsWith("user.")) return { icon: ShieldCheck, tone: "text-primary bg-primary/12" };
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
      <summary className="cursor-pointer font-semibold text-primary select-none hover:underline">Details</summary>
      <div className="surface-muted mt-2 grid gap-2 rounded-xl p-3">
        {changes && Object.keys(changes).length > 0 && (
          <dl className="grid gap-1">
            {Object.entries(changes).map(([field, { from, to }]) => (
              <div key={field} className="flex flex-wrap gap-x-2">
                <dt className="font-semibold">{field}:</dt>
                <dd className="break-all text-subtle">
                  <span className="line-through decoration-destructive/60">{String(from ?? "—")}</span>
                  {" → "}
                  <span className="text-foreground">{String(to ?? "—")}</span>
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
        <p className="text-subtle">
          {describeDevice(entry.userAgent)}
          {entry.ipAddress ? ` · IP ${entry.ipAddress}` : ""}
        </p>
      </div>
    </details>
  );
}

export function AuditList({ entries, compact }: { entries: AuditLog[]; compact?: boolean }) {
  return (
    <ol className="divide-y divide-border">
      {entries.map((entry) => {
        const { icon: Icon, tone } = iconFor(entry.action);
        return (
          <li key={entry.id} className={cn("flex gap-3.5", compact ? "py-3" : "px-5 py-4 sm:px-6")}>
            <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl", tone)}>
              <Icon className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <p className="text-sm font-semibold">{entry.summary}</p>
                <time dateTime={entry.createdAt.toISOString()} className="text-xs whitespace-nowrap text-subtle">
                  {formatDateTime(entry.createdAt)}
                </time>
              </div>
              <p className="text-xs text-subtle">
                {auditActionLabel(entry.action)}
                {entry.actorName ? ` · by ${entry.actorName}` : ""}
                {entry.actorRole ? ` (${ROLE_INFO[entry.actorRole].label})` : ""}
                {!compact && entry.ipAddress ? ` · ${entry.ipAddress}` : ""}
              </p>
              {!compact && <MetadataDetails entry={entry} />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
