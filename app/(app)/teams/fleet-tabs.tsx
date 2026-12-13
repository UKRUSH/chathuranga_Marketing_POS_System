import { Suspense, type ReactNode } from "react";
import { SectionTabs, SectionTabsFallback, type SectionTab } from "@/components/section-tabs";

const TABS: SectionTab[] = [
  { href: "/teams", label: "Teams" },
  { href: "/vehicles", label: "Vehicles" },
];

/** Shared frame for /teams and /vehicles. */
export function FleetLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-6">
      {/* usePathname() is URL data, so it streams behind a boundary on dynamic routes. */}
      <Suspense fallback={<SectionTabsFallback tabs={TABS} label="Teams and vehicles" />}>
        <SectionTabs tabs={TABS} label="Teams and vehicles" />
      </Suspense>
      {children}
    </div>
  );
}
