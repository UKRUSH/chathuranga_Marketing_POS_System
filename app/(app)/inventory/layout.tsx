import { Suspense, type ReactNode } from "react";
import { InventoryTabs, InventoryTabsFallback } from "./inventory-tabs";

export default function InventoryLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-6">
      {/* usePathname() is URL data, so it streams behind a boundary on dynamic routes. */}
      <Suspense fallback={<InventoryTabsFallback />}>
        <InventoryTabs />
      </Suspense>
      {children}
    </div>
  );
}
