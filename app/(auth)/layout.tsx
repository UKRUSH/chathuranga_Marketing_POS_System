import type { ReactNode } from "react";
import { BarChart3, ClipboardList, PackageCheck, ShieldCheck, Truck } from "lucide-react";
import { Brand } from "@/components/layout/brand";
import { ThemeToggle } from "@/components/theme/theme-toggle";

const HIGHLIGHTS = [
  { icon: ClipboardList, title: "Call-center orders", text: "Take phone orders with live stock and reserved quantities." },
  { icon: PackageCheck, title: "Warehouse & vehicle stock", text: "Every movement recorded, approved and traceable." },
  { icon: Truck, title: "Deliveries & field sales", text: "Teams, vehicles, mobile POS and end-of-day returns." },
  { icon: BarChart3, title: "Reports & insight", text: "Sales, stock and profit at a glance." },
];

/** Sign-in screens: brand panel on the left (desktop), form on the right. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden bg-nav text-nav-strong lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        {/* Quiet geometric accent — no blur, no transparency effects. */}
        <svg aria-hidden className="pointer-events-none absolute -right-40 -bottom-40 size-[34rem] text-primary/25" viewBox="0 0 400 400" fill="none">
          <circle cx="200" cy="200" r="199" stroke="currentColor" />
          <circle cx="200" cy="200" r="150" stroke="currentColor" />
          <circle cx="200" cy="200" r="100" stroke="currentColor" />
          <circle cx="200" cy="200" r="50" stroke="currentColor" />
        </svg>
        <div className="absolute inset-x-0 top-0 h-1 bg-primary" aria-hidden />

        <Brand tone="nav" />

        <div className="relative grid max-w-lg gap-10">
          <div className="grid gap-4">
            <p className="text-xs font-semibold tracking-[0.14em] text-primary uppercase">Marketing &amp; Distribution System</p>
            <h2 className="text-4xl leading-[1.15] font-bold tracking-tight text-balance xl:text-[44px]">
              Orders, stock and deliveries — in one place.
            </h2>
            <p className="text-[15px] leading-relaxed text-nav-foreground">
              The operating system for Chathuranga Marketing Service: from the call-center to the warehouse to the customer&apos;s door.
            </p>
          </div>
          <ul className="grid gap-5 sm:grid-cols-2">
            {HIGHLIGHTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="grid gap-2">
                <span className="flex size-9 items-center justify-center rounded-lg border border-nav-border bg-nav-hover text-primary">
                  <Icon className="size-[18px]" aria-hidden />
                </span>
                <p className="text-sm font-semibold">{title}</p>
                <p className="text-[13px] leading-relaxed text-nav-muted">{text}</p>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative flex items-center gap-2 text-xs text-nav-muted">
          <ShieldCheck className="size-3.5" aria-hidden /> Secure, role-based access · every action audited
        </p>
      </aside>

      <div className="flex min-h-dvh flex-col bg-canvas">
        <header className="flex items-center justify-between p-5 sm:p-6">
          <div className="lg:invisible">
            <Brand />
          </div>
          <ThemeToggle />
        </header>
        <main className="flex flex-1 items-center justify-center px-4 pb-12">
          <div className="w-full max-w-[25rem]">{children}</div>
        </main>
        <footer className="p-6 text-center text-xs text-subtle">© Chathuranga Marketing Service</footer>
      </div>
    </div>
  );
}
