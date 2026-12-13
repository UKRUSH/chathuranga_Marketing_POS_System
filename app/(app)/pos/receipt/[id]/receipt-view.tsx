"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Plus, Printer, Share2 } from "lucide-react";
import { toast } from "sonner";
import { PrintPortal } from "@/components/print-portal";
import { Receipt, receiptPageCss, type ReceiptWidth } from "@/components/receipt";
import { Button, buttonVariants } from "@/components/ui/button";
import type { ReceiptData } from "@/lib/data/pos";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

const WIDTHS: { value: ReceiptWidth; label: string }[] = [
  { value: "58", label: "58 mm" },
  { value: "80", label: "80 mm" },
  { value: "a4", label: "A4" },
];
const KEY = "cms-receipt-width";

/** Receipt preview with paper size (remembered on this device), print and share. */
export function ReceiptView({ data, token, saleId }: { data: ReceiptData; token: string; saleId: string }) {
  const [width, setWidth] = useState<ReceiptWidth>("80");
  const [copied, setCopied] = useState(false);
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

  async function share() {
    const url = `${window.location.origin}/r/${token}`;
    const text = `${data.number} — ${formatMoney(data.total)}\nChathuranga Marketing Service`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `Invoice ${data.number}`, text, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      setCopied(true);
      toast.success("Receipt link copied — paste it into a message.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy the link.");
    }
  }

  return (
    <div className="grid gap-4">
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
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={share}>
            {copied ? <Check /> : <Share2 />} Share
          </Button>
          <Button size="sm" onClick={() => window.print()}>
            <Printer /> Print
          </Button>
        </div>
      </div>
      <div className="flex justify-center overflow-x-auto rounded-xl bg-foreground/5 p-4">
        <div className={cn("shadow-lg", width === "a4" && "w-full max-w-[210mm]")}>
          <Receipt data={data} width={width} />
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-2 print:hidden">
        <Link href="/pos" className={buttonVariants({ size: "lg" })}>
          <Plus /> New sale
        </Link>
        <Link href={`/sales/${saleId}`} className={buttonVariants({ variant: "outline", size: "lg" })}>
          Sale details
        </Link>
      </div>
      <PrintPortal>
        <style>{receiptPageCss(width)}</style>
        <Receipt data={data} width={width} />
      </PrintPortal>
    </div>
  );
}
