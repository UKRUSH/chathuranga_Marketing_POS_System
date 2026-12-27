"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ListChecks, Printer } from "lucide-react";
import { DeliveryBillDoc } from "@/components/delivery-bill";
import { PrintPortal } from "@/components/print-portal";
import { receiptPageCss, type ReceiptWidth } from "@/components/receipt";
import { Button, buttonVariants } from "@/components/ui/button";
import type { DeliveryBill } from "@/lib/data/delivery-bill";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

const WIDTHS: { value: ReceiptWidth; label: string }[] = [
  { value: "58", label: "58 mm" },
  { value: "80", label: "80 mm" },
  { value: "a4", label: "A4" },
];
/** Shared with the old POS receipts: the paper this device's printer takes. */
const KEY = "cms-receipt-width";

export function BillView({ data, deliveryId }: { data: DeliveryBill; deliveryId: string }) {
  const [width, setWidth] = useState<ReceiptWidth>("58");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY) as ReceiptWidth | null;
      if (saved && WIDTHS.some((w) => w.value === saved)) setWidth(saved); // eslint-disable-line react-hooks/set-state-in-effect
    } catch {
      /* storage unavailable */
    }
  }, []);
  function choose(w: ReceiptWidth) {
    setWidth(w);
    try {
      localStorage.setItem(KEY, w);
    } catch {
      /* ignore */
    }
  }
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 print:hidden">
        {[
          { label: "Monthly package price", value: data.packagePrice, tone: "" },
          { label: data.status === "partially_delivered" ? "Delivered value" : "Order total", value: data.total, tone: "" },
          { label: "Paid now", value: data.paid, tone: "text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]" },
          { label: "Remaining", value: data.remaining, tone: data.remaining > 0.005 ? "text-destructive" : "" },
        ].map((x) => (
          <div key={x.label} className="surface grid rounded-xl p-3 text-center">
            <span className="text-xs text-subtle">{x.label}</span>
            <span className={cn("text-lg font-extrabold tabular-nums sm:text-xl", x.tone)}>{formatMoney(x.value)}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex gap-1 rounded-lg border border-border bg-surface p-1" role="radiogroup" aria-label="Paper">
          {WIDTHS.map((w) => (
            <button
              key={w.value}
              type="button"
              role="radio"
              aria-checked={width === w.value}
              onClick={() => choose(w.value)}
              className={cn("rounded-md px-3 py-1.5 text-xs font-semibold", width === w.value ? "bg-secondary text-secondary-foreground" : "text-subtle hover:text-foreground")}
            >
              {w.label}
            </button>
          ))}
        </div>
        <Button size="lg" onClick={() => window.print()}>
          <Printer /> Print bill
        </Button>
      </div>
      <div className="flex justify-center overflow-x-auto rounded-xl bg-foreground/5 p-4">
        <div className={cn("shadow-lg", width === "a4" && "w-full max-w-[210mm]")}>
          <DeliveryBillDoc data={data} width={width} />
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-2 print:hidden">
        <Link href="/deliveries/today" className={buttonVariants({ size: "lg" })}>
          <ListChecks /> Next delivery
        </Link>
        <Link href={`/deliveries/${deliveryId}`} className={buttonVariants({ variant: "outline", size: "lg" })}>
          Delivery details
        </Link>
      </div>
      <PrintPortal>
        <style>{receiptPageCss(width)}</style>
        <DeliveryBillDoc data={data} width={width} />
      </PrintPortal>
    </div>
  );
}
