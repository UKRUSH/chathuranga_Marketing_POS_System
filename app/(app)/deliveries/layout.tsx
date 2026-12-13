import { Suspense, type ReactNode } from "react";
import { SectionTabs, SectionTabsFallback, type SectionTab } from "@/components/section-tabs";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";

const ALL_TABS: (SectionTab & { show: (role: Parameters<typeof can>[0]) => boolean })[] = [
  { href: "/deliveries/today", label: "Today's run", show: () => true },
  { href: "/deliveries", label: "All deliveries", show: () => true },
  { href: "/deliveries/assign", label: "Assign orders", show: (role) => can(role, "delivery.manage") },
];

const FALLBACK = ALL_TABS.slice(0, 2).map(({ href, label }) => ({ href, label }));

export default function DeliveriesLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-6">
      <Suspense fallback={<SectionTabsFallback tabs={FALLBACK} label="Deliveries" />}>
        <Tabs />
      </Suspense>
      {children}
    </div>
  );
}

async function Tabs() {
  const user = await requireUser();
  const tabs = ALL_TABS.filter((t) => t.show(user.role)).map(({ href, label }) => ({ href, label }));
  return <SectionTabs tabs={tabs} label="Deliveries" />;
}
