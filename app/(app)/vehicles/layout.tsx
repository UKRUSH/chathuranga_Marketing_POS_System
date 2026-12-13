import type { ReactNode } from "react";
import { FleetLayout } from "../teams/fleet-tabs";

export default function VehiclesLayout({ children }: { children: ReactNode }) {
  return <FleetLayout>{children}</FleetLayout>;
}
