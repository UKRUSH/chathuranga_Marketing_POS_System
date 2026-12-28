"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActiveTabInView } from "@/lib/use-active-tab-in-view";
import { cn } from "@/lib/utils";

export type SectionTab = { href: string; label: string };

/**
 * Pill tabs for a module's sub-pages. The active tab is the one whose href is the longest prefix
 * of the current path, so detail pages (e.g. /deliveries/<id>) highlight their list tab.
 */
export function SectionTabs({ tabs, label }: { tabs: SectionTab[]; label: string }) {
  return <TabsBar tabs={tabs} label={label} pathname={usePathname()} />;
}

/** Same bar without a highlighted tab: the static-shell fallback while the URL is unknown. */
export function SectionTabsFallback({ tabs, label }: { tabs: SectionTab[]; label: string }) {
  return <TabsBar tabs={tabs} label={label} pathname="" />;
}

function TabsBar({ tabs, label, pathname }: { tabs: SectionTab[]; label: string; pathname: string }) {
  const active = tabs
    .filter((t) => pathname === t.href || pathname.startsWith(`${t.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const ref = useActiveTabInView<HTMLElement>(pathname);
  return (
    <nav ref={ref} aria-label={label} className="surface -mx-1 flex gap-1 overflow-x-auto rounded-xl p-1 print:hidden">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={active === tab.href ? "page" : undefined}
          className={cn(
            "shrink-0 rounded-lg px-3.5 py-2 text-[13.5px] font-semibold whitespace-nowrap transition-colors",
            active === tab.href ? "bg-primary text-primary-foreground shadow-sm" : "text-subtle hover:bg-accent hover:text-accent-foreground",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
