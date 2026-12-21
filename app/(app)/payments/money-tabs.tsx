import { Suspense, type ReactNode } from "react";
import { SectionTabs, SectionTabsFallback, type SectionTab } from "@/components/section-tabs";

const TABS: SectionTab[] = [
  { href: "/payments", label: "Payments" },
  { href: "/payments/installments", label: "Installments" },
  { href: "/cash-handovers", label: "Cash hand-overs" },
  { href: "/refunds", label: "Returns & refunds" },
];

/** Shared frame for /payments, /cash-handovers and /refunds. */
export function MoneyLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-6">
      <Suspense fallback={<SectionTabsFallback tabs={TABS} label="Payments" />}>
        <SectionTabs tabs={TABS} label="Payments" />
      </Suspense>
      {children}
    </div>
  );
}
