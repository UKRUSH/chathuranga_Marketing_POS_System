"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeftRight, Boxes, ClipboardCheck, ClipboardList, Package, PackageX, Truck } from "lucide-react";
import { useActiveTabInView } from "@/lib/use-active-tab-in-view";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/inventory", label: "Stock", icon: Boxes, exact: true },
  { href: "/inventory/packege", label: "Packege", icon: Package },
  { href: "/inventory/receipts", label: "Goods received", icon: Truck },
  { href: "/inventory/adjustments", label: "Adjustments", icon: ClipboardCheck },
  { href: "/inventory/damaged", label: "Damaged", icon: PackageX },
  { href: "/inventory/stock-take", label: "Stock take", icon: ClipboardList },
  { href: "/inventory/movements", label: "Movements", icon: ArrowLeftRight },
];

export function InventoryTabs() {
  return <TabsBar pathname={usePathname()} />;
}

/** Same bar without a highlighted tab: the static-shell fallback while the URL is unknown. */
export function InventoryTabsFallback() {
  return <TabsBar pathname="" />;
}

function TabsBar({ pathname }: { pathname: string }) {
  const ref = useActiveTabInView<HTMLElement>(pathname);
  return (
    <nav ref={ref} aria-label="Inventory sections" className="inv-tabs surface -mx-1 flex gap-1 overflow-x-auto rounded-xl p-1 print:hidden">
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
              "inv-tab inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-[13.5px] font-semibold whitespace-nowrap transition-colors",
              active ? "bg-primary text-primary-foreground shadow-sm" : "text-subtle hover:bg-accent hover:text-accent-foreground",
            )}
          >
            <tab.icon className="size-4 shrink-0" aria-hidden />
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
