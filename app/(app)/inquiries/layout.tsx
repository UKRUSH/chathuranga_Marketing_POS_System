import { Suspense, type ReactNode } from "react";
import { SectionTabs, SectionTabsFallback, type SectionTab } from "@/components/section-tabs";

const TABS: SectionTab[] = [
  { href: "/inquiries", label: "Inquiries" },
  { href: "/inquiries/damage", label: "Damage" },
];

export default function InquiriesLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-5">
      <Suspense fallback={<SectionTabsFallback tabs={TABS} label="Inquiries" />}>
        <SectionTabs tabs={TABS} label="Inquiries" />
      </Suspense>
      {children}
    </div>
  );
}
