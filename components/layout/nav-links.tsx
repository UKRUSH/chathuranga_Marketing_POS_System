"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LIVE_PART, navForRole } from "@/lib/navigation";
import type { Role } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";

export function NavLinks({
  role,
  onNavigate,
  badges = {},
}: {
  role: Role;
  onNavigate?: () => void;
  /** Small counters next to menu items, e.g. low-stock products on Inventory. */
  badges?: Record<string, number>;
}) {
  const pathname = usePathname();
  const sections = navForRole(role);

  return (
    <nav aria-label="Main" className="grid gap-5">
      {sections.map((section) => (
        <div key={section.title} className="grid gap-1">
          <p className="px-3 pb-1 text-[11px] font-bold tracking-wider text-subtle uppercase">{section.title}</p>
          {section.items.map(({ href, label, icon: Icon, part }) => {
            const live = part <= LIVE_PART;
            const active = pathname === href || pathname.startsWith(`${href}/`);

            if (!live) {
              return (
                <span
                  key={href}
                  aria-disabled
                  title={`Coming in Part ${part}`}
                  className="flex h-10 cursor-not-allowed items-center gap-3 rounded-full px-3 text-sm font-medium text-subtle/70"
                >
                  <Icon className="size-[18px] shrink-0 opacity-60" aria-hidden />
                  <span className="flex-1 truncate">{label}</span>
                  <span className="rounded-full bg-foreground/6 px-2 py-0.5 text-[10px] font-bold tracking-wide">
                    Part {part}
                  </span>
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
                  "group flex h-10 items-center gap-3 rounded-full px-3 text-sm font-semibold transition-colors focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none",
                  active
                    ? "bg-primary text-primary-foreground shadow-[0_8px_22px_-10px_var(--primary)]"
                    : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                )}
              >
                <Icon className="size-[18px] shrink-0" aria-hidden />
                <span className="flex-1 truncate">{label}</span>
                {badges[href] ? (
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums",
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
