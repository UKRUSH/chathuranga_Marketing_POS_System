import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { Brand } from "@/components/layout/brand";
import { ThemeToggle } from "@/components/theme/theme-toggle";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between p-4 sm:p-6">
        <Brand />
        <ThemeToggle />
      </header>
      <main className="flex flex-1 items-center justify-center px-4 pb-10">
        <div className="w-full max-w-[26rem]">{children}</div>
      </main>
      <footer className="flex items-center justify-center gap-2 p-6 text-xs text-subtle">
        <ShieldCheck className="size-3.5" aria-hidden />
        Secure sign-in · Chathuranga Marketing Service
      </footer>
    </div>
  );
}
