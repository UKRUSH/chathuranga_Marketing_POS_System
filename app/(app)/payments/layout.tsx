import type { ReactNode } from "react";
import { MoneyLayout } from "./money-tabs";

export default function PaymentsLayout({ children }: { children: ReactNode }) {
  return <MoneyLayout>{children}</MoneyLayout>;
}
