import Link from "next/link";
import { Truck } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Logo mark + name. `tone="nav"` is for the navy sidebar (light text); `"default"` for light
 * surfaces. Replace the icon with the client's logo when it is supplied.
 */
export function Brand({
  className,
  compact,
  tone = "default",
  name = "Chathuranga",
  tagline = "Marketing & Distribution",
}: {
  className?: string;
  compact?: boolean;
  tone?: "default" | "nav";
  name?: string;
  tagline?: string;
}) {
  return (
    <Link
      href="/dashboard"
      aria-label={compact ? "Chathuranga — go to dashboard" : undefined}
      className={cn("flex items-center gap-3 rounded-lg focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none", className)}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
        <Truck className="size-[18px]" aria-hidden />
      </span>
      {!compact && (
        <span className="grid leading-tight">
          <span className={cn("text-[15px] font-bold tracking-tight", tone === "nav" ? "text-nav-strong" : "text-foreground")}>{name}</span>
          <span className={cn("text-[11px] font-medium", tone === "nav" ? "text-nav-muted" : "text-subtle")}>{tagline}</span>
        </span>
      )}
    </Link>
  );
}
