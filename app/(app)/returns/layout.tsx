import type { ReactNode } from "react";
import { VehicleStockLayout } from "../transfers/stock-tabs";

export default function ReturnsLayout({ children }: { children: ReactNode }) {
  return <VehicleStockLayout>{children}</VehicleStockLayout>;
}
