"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/inventory", label: "Stock", exact: true },
  { href: "/inventory/receipts", label: "Goods received" },
  { href: "/inventory/adjustments", label: "Adjustments" },
  { href: "/inventory/damaged", label: "Damaged" },
  { href: "/inventory/stock-take", label: "Stock take" },
  { href: "/inventory/movements", label: "Movements" },
];

export function InventoryTabs() {
  return <TabsBar pathname={usePathname()} />;
}

/** Same bar without a highlighted tab: the static-shell fallback while the URL is unknown. */
export function InventoryTabsFallback() {
  return <TabsBar pathname="" />;
}

function TabsBar({ pathname }: { pathname: string }) {
  return (
    <nav aria-label="Inventory sections" className="glass-subtle -mx-1 flex gap-1 overflow-x-auto rounded-full p-1 print:hidden">
      {TABS.map((tab) => {
        const active = tab.exact
          ? pathname === tab.href || (/^\/inventory\/[0-9a-f-]{36}$/.test(pathname) && tab.href === "/inventory")
          : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors",
              active ? "bg-primary text-primary-foreground shadow-sm" : "text-subtle hover:bg-accent hover:text-accent-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
