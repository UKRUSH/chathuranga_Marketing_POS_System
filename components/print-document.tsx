import type { ReactNode } from "react";
import { PrintedAt } from "@/components/print-portal";
import { BUSINESS, businessContactLine } from "@/lib/business";
import { amountInWords, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

/*
 * Building blocks for printed A4 documents (invoices, receipts, notes, sheets). Always black on
 * white with light grey fills, so they read clearly on any printer and as a saved PDF. Tables use
 * the `.doc-table` styles in globals.css (`num` = right-aligned figure, `idx` = row number).
 * Works in server and client components.
 */

export type DocFact = [label: string, value: ReactNode];

/** A fact value with a smaller second line, e.g. a person and when they did it. */
export function FactWithNote({ main, note }: { main: ReactNode; note?: ReactNode }) {
  return (
    <>
      {main}
      {note && <span className="block text-[8.5pt] font-normal text-neutral-600">{note}</span>}
    </>
  );
}

/** Letterhead + document title band: business on the left, document name, number, status and dates on the right. */
export function DocHeader({ title, number, status, lines = [] }: { title: string; number?: string; status?: string; lines?: ReactNode[] }) {
  const contact = businessContactLine();
  return (
    <header className="mb-5">
      <div className="flex items-start justify-between gap-6">
        <div className="flex min-w-0 items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- plain, eager <img> so it is loaded before the print dialog opens */}
          <img src={BUSINESS.logo} alt="" width={64} height={64} className="size-[18mm] shrink-0" />
          <div className="min-w-0">
            <p className="text-[16pt] leading-tight font-extrabold tracking-tight">{BUSINESS.name}</p>
            <p className="text-[9pt] text-neutral-600">{BUSINESS.tagline}</p>
            {contact && <p className="mt-0.5 text-[8.5pt] text-neutral-600">{contact}</p>}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[9pt] font-bold tracking-[0.14em] text-neutral-600 uppercase">{title}</p>
          {number && <p className="font-mono text-[15pt] leading-tight font-bold">{number}</p>}
          {status && <p className="mt-1 inline-block rounded border border-black px-2 py-px text-[8pt] font-bold tracking-wide uppercase">{status}</p>}
          {lines.map((line, i) => (
            <p key={i} className="text-[9pt]">
              {line}
            </p>
          ))}
        </div>
      </div>
      <div className="mt-3 h-[3px] bg-black" aria-hidden />
    </header>
  );
}

/** Key facts in a ruled grid: small grey label above a bold value. */
export function DocFacts({ facts, columns = 3, className }: { facts: DocFact[]; columns?: 2 | 3 | 4; className?: string }) {
  const shown = facts.filter(([, value]) => value != null && value !== "" && value !== false);
  if (shown.length === 0) return null;
  return (
    <dl className={cn("mb-5 grid border-t border-l border-neutral-300", columns === 2 ? "grid-cols-2" : columns === 4 ? "grid-cols-4" : "grid-cols-3", className)}>
      {shown.map(([label, value]) => (
        <div key={label} className="border-r border-b border-neutral-300 px-2.5 py-1.5">
          <dt className="text-[7.5pt] font-semibold tracking-wider text-neutral-600 uppercase">{label}</dt>
          <dd className="font-semibold wrap-break-word">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Side-by-side boxes, each with a shaded heading — "Bill to", "Deliver to", "Vehicle"… The first line is bold (a name) unless `plain`. */
export function DocPanels({ panels }: { panels: { title: string; lines: ReactNode[]; plain?: boolean }[] }) {
  return (
    <div className={cn("mb-5 grid gap-4", panels.length >= 3 ? "grid-cols-3" : panels.length === 2 ? "grid-cols-2" : "grid-cols-1")}>
      {panels.map((panel) => (
        <section key={panel.title} className="border border-neutral-400">
          <h2 className="border-b border-neutral-400 bg-neutral-100 px-2.5 py-1 text-[7.5pt] font-bold tracking-wider uppercase">{panel.title}</h2>
          <div className="grid gap-0.5 px-2.5 py-2">
            {panel.lines
              .filter((line) => line != null && line !== "" && line !== false)
              .map((line, i) => (
                <p key={i} className={cn("wrap-break-word", i === 0 && !panel.plain && "font-bold")}>
                  {line}
                </p>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export type DocTotalRow = { label: string; value: string; tone?: "grand" | "strong" | "muted" };

/** Right-hand totals box; the "grand" row is a solid black bar. */
export function DocTotals({ rows, children }: { rows: DocTotalRow[]; children?: ReactNode }) {
  return (
    <div className="mt-4 flex items-start justify-between gap-6 break-inside-avoid">
      <div className="min-w-0 flex-1">{children}</div>
      <div className="w-80 shrink-0 border border-black">
        {rows.map((row) => (
          <p
            key={row.label}
            className={cn(
              "flex justify-between gap-4 px-3 py-1 tabular-nums",
              row.tone === "grand" && "bg-black py-1.5 text-[12pt] font-extrabold text-white",
              row.tone === "strong" && "border-t border-black font-bold",
              row.tone === "muted" && "text-neutral-600",
            )}
          >
            <span>{row.label}</span>
            <span className="whitespace-nowrap">{row.value}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

/** The amount in words, for invoices and receipts. */
export function DocAmountWords({ amount }: { amount: number }) {
  return (
    <p className="text-[9pt]">
      <span className="font-semibold text-neutral-600">Amount in words: </span>
      <span className="italic">{amountInWords(amount)}</span>
    </p>
  );
}

/** A large boxed amount (payment receipts, hand-overs) with the amount in words beneath. */
export function DocAmount({ label, amount, note }: { label: string; amount: number; note?: ReactNode }) {
  return (
    <div className="mb-5 flex items-stretch border-2 border-black break-inside-avoid">
      <div className="flex flex-col justify-center bg-black px-4 py-2 text-white">
        <p className="text-[8pt] font-bold tracking-wider uppercase">{label}</p>
        <p className="text-[20pt] leading-tight font-extrabold tabular-nums">{formatMoney(amount)}</p>
      </div>
      <div className="flex flex-1 flex-col justify-center gap-0.5 px-4 py-2">
        <p className="italic">{amountInWords(amount)}</p>
        {note && <p className="text-[9pt] text-neutral-700">{note}</p>}
      </div>
    </div>
  );
}

/** A labelled note box (order notes, collector's note…). */
export function DocNote({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-4 border-l-4 border-neutral-400 bg-neutral-50 px-3 py-1.5 break-inside-avoid">
      <p className="text-[7.5pt] font-bold tracking-wider text-neutral-600 uppercase">{label}</p>
      <p className="whitespace-pre-line">{children}</p>
    </div>
  );
}

/** Signature lines. Give a name to print it above the line. */
export function DocSignatures({ items }: { items: (string | { label: string; name?: string | null })[] }) {
  return (
    <div className={cn("mt-14 grid gap-10 break-inside-avoid", items.length >= 3 ? "grid-cols-3" : "grid-cols-2")}>
      {items.map((item) => {
        const { label, name } = typeof item === "string" ? { label: item, name: null } : item;
        return (
          <div key={label}>
            <p className="h-5 text-center font-semibold">{name}</p>
            <div className="border-t border-black pt-1 text-[8.5pt]">
              {label}
              <span className="float-right text-neutral-500">Date: ____________</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Closing line + when it was printed. */
export function DocFooter({ message, printed = true }: { message?: string; printed?: boolean }) {
  return (
    <footer className="mt-8 break-inside-avoid">
      {message && <p className="mb-2 text-center text-[9.5pt] font-semibold">{message}</p>}
      <div className="flex justify-between gap-4 border-t border-neutral-300 pt-1.5 text-[7.5pt] text-neutral-500">
        <span>{BUSINESS.name} · computer-generated document</span>
        {printed && (
          <span>
            Printed <PrintedAt />
          </span>
        )}
      </div>
    </footer>
  );
}

/** Large diagonal watermark for documents that are not final — VOID, CANCELLED, DRAFT… */
export function DocStamp({ label, tone = "red" }: { label: string; tone?: "red" | "grey" }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center overflow-hidden" aria-label={label}>
      <span
        className={cn(
          "-rotate-20 rounded-md border-[5px] px-6 py-1 font-sans text-[38pt] font-black tracking-[0.2em] whitespace-nowrap uppercase opacity-25",
          tone === "red" ? "border-red-600 text-red-600" : "border-neutral-500 text-neutral-500",
        )}
      >
        {label}
      </span>
    </div>
  );
}
