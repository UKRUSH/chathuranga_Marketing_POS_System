"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Permission } from "@/lib/auth/permissions";
import { LIVE_PART, navFor } from "@/lib/navigation";
import { cn } from "@/lib/utils";

/** Main menu, styled for the navy sidebar / drawer. */
export function NavLinks({
  permissions,
  onNavigate,
  admin,
  badges = {},
}: {
  /** The user's effective permissions (from the server). */
  admin?: boolean;
  permissions: Permission[];
  onNavigate?: () => void;
  /** Small counters next to menu items, e.g. low-stock products on Inventory. */
  badges?: Record<string, number>;
}) {
  const pathname = usePathname();
  const sections = navFor(permissions, admin);

  return (
    <nav aria-label="Main" className="grid gap-6">
      {sections.map((section) => (
        <div key={section.title} className="grid gap-0.5">
          <p className="px-3 pb-1.5 text-[10.5px] font-semibold tracking-[0.08em] text-nav-muted uppercase">{section.title}</p>
          {section.items.map(({ href, label, icon: Icon, part, match = [] }) => {
            const live = part <= LIVE_PART;
            const active = [href, ...match].some((p) => pathname === p || pathname.startsWith(`${p}/`));

            if (!live) {
              return (
                <span
                  key={href}
                  aria-disabled
                  title={`Coming in Part ${part}`}
                  className="flex h-9 cursor-not-allowed items-center gap-3 rounded-lg px-3 text-[13.5px] font-medium text-nav-muted"
                >
                  <Icon className="size-[17px] shrink-0 opacity-70" aria-hidden />
                  <span className="flex-1 truncate">{label}</span>
                  <span className="rounded border border-nav-border px-1.5 py-px text-[10px] font-semibold">Part {part}</span>
                </span>
              );
            }

            return (
              <Link
                key={href}
                href={href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-9 items-center gap-3 rounded-lg px-3 text-[13.5px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none",
                  active ? "bg-primary text-primary-foreground shadow-sm" : "text-nav-foreground hover:bg-nav-hover hover:text-nav-strong",
                )}
              >
                <Icon className="size-[17px] shrink-0" aria-hidden />
                <span className="flex-1 truncate">{label}</span>
                {badges[href] ? (
                  <span
                    className={cn(
                      "min-w-5 rounded-full px-1.5 py-px text-center text-[10.5px] font-bold tabular-nums",
                      active ? "bg-primary-foreground/25 text-primary-foreground" : "bg-destructive text-destructive-foreground",
                    )}
                    title={`${badges[href]} need attention`}
                  >
                    {badges[href]}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
