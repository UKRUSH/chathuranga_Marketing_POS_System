import type { ReactNode } from "react";
import { FleetLayout } from "./fleet-tabs";

export default function TeamsLayout({ children }: { children: ReactNode }) {
  return <FleetLayout>{children}</FleetLayout>;
}
