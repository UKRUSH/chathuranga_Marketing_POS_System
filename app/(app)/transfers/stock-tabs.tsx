import { Suspense, type ReactNode } from "react";
import { SectionTabs, SectionTabsFallback, type SectionTab } from "@/components/section-tabs";

const TABS: SectionTab[] = [
  { href: "/transfers", label: "Loading" },
  { href: "/returns", label: "Returns" },
  { href: "/returns/discrepancies", label: "Discrepancies" },
];

/** Shared frame for /transfers and /returns. */
export function VehicleStockLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-6">
      <Suspense fallback={<SectionTabsFallback tabs={TABS} label="Vehicle stock" />}>
        <SectionTabs tabs={TABS} label="Vehicle stock" />
      </Suspense>
      {children}
    </div>
  );
}
