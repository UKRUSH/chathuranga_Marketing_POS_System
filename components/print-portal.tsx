"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { BUSINESS } from "@/lib/business";

/**
 * Renders printable content into a body-level `.print-root` (see globals.css), so printing
 * shows only this content with no app chrome and no blank pages.
 *
 * The container is created in an effect and removed on cleanup. Next.js keeps recently visited
 * pages mounted but hidden (React <Activity>), and hiding runs effect cleanups — so a page you
 * navigated away from can never leak into a printout.
 */
export function PrintPortal({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const el = document.createElement("div");
    el.className = "print-root";
    document.body.appendChild(el);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the portal target only exists after mount
    setTarget(el);
    return () => {
      el.remove();
      setTarget(null);
    };
  }, []);
  return target ? createPortal(children, target) : null;
}

export function PrintButton({ label = "Print", variant = "outline" }: { label?: string; variant?: ButtonVariant }) {
  return (
    <Button variant={variant} size="sm" onClick={() => window.print()}>
      <Printer /> {label}
    </Button>
  );
}

/**
 * A4 portrait document on the company letterhead (invoices, receipts, GRNs, count sheets…).
 * When printed, the letterhead image is `position: fixed`, so Chrome repeats it on every sheet,
 * and the frame table's empty thead/tfoot repeat too — keeping each page's content clear of the
 * letterhead's header and footer bands. On screen it is a single sheet preview. See `.letterhead` in globals.css.
 */
export function PrintPage({ children }: { children: ReactNode }) {
  return (
    <div className="doc letterhead relative bg-white font-sans text-[10pt] leading-snug text-black" style={{ backgroundImage: `url(${BUSINESS.letterhead})` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- plain, eager <img> so it is loaded before the print dialog opens */}
      <img src={BUSINESS.letterhead} alt="" className="letterhead-sheet" />
      <table className="letterhead-frame">
        <thead>
          <tr>
            <td>
              <div className="letterhead-top" />
            </td>
          </tr>
        </thead>
        <tfoot>
          <tr>
            <td>
              <div className="letterhead-bottom" />
            </td>
          </tr>
        </tfoot>
        <tbody>
          <tr>
            <td className="letterhead-body">{children}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

const printedFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Colombo", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });

/** The moment the document is printed (refreshed just before the print dialog opens). */
export function PrintedAt() {
  const [now, setNow] = useState("");
  useEffect(() => {
    const update = () => setNow(printedFmt.format(new Date()));
    update();
    window.addEventListener("beforeprint", update);
    return () => window.removeEventListener("beforeprint", update);
  }, []);
  return <>{now}</>;
}
