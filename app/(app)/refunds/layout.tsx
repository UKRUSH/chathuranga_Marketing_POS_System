import type { ReactNode } from "react";
import { MoneyLayout } from "../payments/money-tabs";

export default function RefundsLayout({ children }: { children: ReactNode }) {
  return <MoneyLayout>{children}</MoneyLayout>;
}
