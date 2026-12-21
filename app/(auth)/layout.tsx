import type { ReactNode } from "react";
import { BarChart3, ClipboardList, PackageCheck, ShieldCheck, Truck } from "lucide-react";
import { DeliveryScene } from "@/components/auth/delivery-scene";
import { Brand } from "@/components/layout/brand";
import { ThemeToggle } from "@/components/theme/theme-toggle";

const LOGIN_BRAND = { name: "Chathuranga Marketing Service", tagline: "CMS Group" };

const HIGHLIGHTS = [
  { icon: ClipboardList, title: "Call-center orders", text: "Phone orders with live, reserved stock." },
  { icon: PackageCheck, title: "Warehouse & vehicle stock", text: "Every movement approved and traceable." },
  { icon: Truck, title: "Deliveries & field POS", text: "Teams, vans, mobile sales, daily returns." },
  { icon: BarChart3, title: "Live dashboard & reports", text: "Sales, stock, cash and profit at a glance." },
];

/** Sign-in screens: animated brand panel on the left (desktop), form on the right. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden bg-nav text-nav-strong lg:flex lg:flex-col lg:justify-between lg:gap-6 lg:px-12 lg:py-10 xl:px-14">
        <div className="absolute inset-x-0 top-0 h-1 bg-primary" aria-hidden />
        {/* soft brand glow behind the scene */}
        <div
          aria-hidden
          className="pointer-events-none absolute -top-32 -right-32 size-[30rem] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklch,var(--primary)_22%,transparent),transparent)]"
        />

        <Brand tone="nav" className="relative" name={LOGIN_BRAND.name} tagline={LOGIN_BRAND.tagline} />

        <div className="relative mx-auto grid w-full max-w-xl justify-items-center gap-7">
          <div className="animate-in w-full max-w-[34rem] rounded-2xl border border-nav-border bg-nav-hover/60 p-4 xl:p-5 [@media(max-height:760px)]:max-w-[26rem]">
            <DeliveryScene />
          </div>

          <div className="grid gap-3 text-center">
            <p className="text-xs font-semibold tracking-[0.14em] text-primary uppercase">Marketing &amp; Distribution System</p>
            <h2 className="text-[34px] leading-[1.15] font-bold tracking-tight text-balance xl:text-[40px]">
              From the call-center to the customer&apos;s door.
            </h2>
            <p className="text-[15px] leading-relaxed text-nav-foreground">
              Orders, warehouse and vehicle stock, deliveries, field sales and payments — one live system for Chathuranga Marketing Service.
            </p>
          </div>

          <ul className="grid w-full gap-x-6 gap-y-4 sm:grid-cols-2 [@media(max-height:860px)]:hidden">
            {HIGHLIGHTS.map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="animate-in flex gap-3" style={{ animationDelay: `${120 + i * 60}ms` }}>
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-nav-border bg-nav-hover text-primary">
                  <Icon className="size-[18px]" aria-hidden />
                </span>
                <span className="grid gap-0.5">
                  <span className="text-sm font-semibold">{title}</span>
                  <span className="text-[13px] leading-snug text-nav-muted">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative flex items-center gap-2 text-xs text-nav-muted">
          <ShieldCheck className="size-3.5" aria-hidden /> Secure, role-based access · every action audited
        </p>
      </aside>

      <div className="login-canvas flex min-h-dvh flex-col">
        <header className="flex items-center justify-between p-5 sm:p-6">
          <div className="lg:invisible">
            <Brand name={LOGIN_BRAND.name} tagline={LOGIN_BRAND.tagline} />
          </div>
          <ThemeToggle />
        </header>
        <main className="flex flex-1 items-center justify-center px-4 pb-12">
          <div className="grid w-full max-w-[25rem] gap-5">
            {/* Phones and tablets get a compact version of the scene. */}
            <div className="animate-in -mb-1 px-2 lg:hidden">
              <DeliveryScene tone="canvas" compact />
            </div>
            {children}
          </div>
        </main>
        <footer className="p-6 text-center text-xs text-subtle">© Chathuranga Marketing Service</footer>
      </div>
    </div>
  );
}
