import type { ReactNode } from "react";

/** Frame for /vehicles (teams are now each vehicle's crew, so there is no Teams tab). */
export function FleetLayout({ children }: { children: ReactNode }) {
  return <div className="grid gap-6">{children}</div>;
}
