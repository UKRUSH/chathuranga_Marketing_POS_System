"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import { Button, type ButtonVariant } from "@/components/ui/button";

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

/** A4 portrait document page with comfortable margins (for GRNs, count sheets, invoices). */
export function PrintPage({ children }: { children: ReactNode }) {
  return <div className="doc relative bg-white p-[14mm] font-sans text-[10pt] leading-snug text-black">{children}</div>;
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
