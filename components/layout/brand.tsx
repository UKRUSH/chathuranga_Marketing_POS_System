import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Logo mark + name. `tone="nav"` is for the navy sidebar (light text); `"default"` for light
 * surfaces. The mark is the company logo (public/brand/cms-logo.png).
 */
export function Brand({
  className,
  compact,
  tone = "default",
  name = "Chathuranga",
  tagline = "Marketing Service",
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
      aria-label={compact ? "Chathuranga Marketing Service — go to dashboard" : undefined}
      className={cn("flex items-center gap-3 rounded-lg focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none", className)}
    >
      <Image src="/brand/cms-logo.png" alt="" width={40} height={40} loading="eager" className="size-10 shrink-0 rounded-full" />
      {!compact && (
        <span className="grid leading-tight">
          <span className={cn("text-[15px] font-bold tracking-tight", tone === "nav" ? "text-nav-strong" : "text-foreground")}>{name}</span>
          <span className={cn("text-[11px] font-medium", tone === "nav" ? "text-nav-muted" : "text-subtle")}>{tagline}</span>
        </span>
      )}
    </Link>
  );
}
