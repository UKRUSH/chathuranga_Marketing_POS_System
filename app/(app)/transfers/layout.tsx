import type { ReactNode } from "react";
import { VehicleStockLayout } from "./stock-tabs";

export default function TransfersLayout({ children }: { children: ReactNode }) {
  return <VehicleStockLayout>{children}</VehicleStockLayout>;
}
