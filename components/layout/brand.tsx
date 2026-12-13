import Link from "next/link";
import { Truck } from "lucide-react";
import { cn } from "@/lib/utils";

export function Brand({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <Link
      href="/dashboard"
      className={cn("flex items-center gap-3 rounded-2xl focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none", className)}
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-primary to-[color-mix(in_oklch,var(--primary)_55%,var(--chart-2))] text-primary-foreground shadow-[0_8px_22px_-8px_var(--primary)]">
        <Truck className="size-5" aria-hidden />
      </span>
      {!compact && (
        <span className="grid leading-tight">
          <span className="text-sm font-extrabold tracking-tight">Chathuranga</span>
          <span className="text-[11px] font-semibold tracking-wide text-subtle">Marketing &amp; Distribution</span>
        </span>
      )}
    </Link>
  );
}
