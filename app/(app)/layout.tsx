import { Suspense, type ReactNode } from "react";
import { Brand } from "@/components/layout/brand";
import { MobileNav } from "@/components/layout/mobile-nav";
import { NavLinks } from "@/components/layout/nav-links";
import { UserMenu } from "@/components/layout/user-menu";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Skeleton } from "@/components/ui/skeleton";
import { cache } from "react";
import { requireUser } from "@/lib/auth/dal";
import { can, ROLE_INFO, type Role } from "@/lib/auth/permissions";
import { lowStockCount } from "@/lib/data/inventory";

/** Menu counters, computed once per request for both the sidebar and the phone menu. */
const navBadges = cache(async (role: Role): Promise<Record<string, number>> => {
  if (!can(role, "inventory.view")) return {};
  const low = await lowStockCount();
  return low ? { "/inventory": low } : {};
});

/**
 * Shell for every signed-in page. The frame (sidebar glass, header glass) is static and
 * prerendered; only the parts that depend on who is signed in stream in behind <Suspense>.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh lg:pl-[18.5rem]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[18.5rem] p-3 lg:block">
        <div className="glass-strong flex h-full flex-col rounded-xl">
          <div className="p-5">
            <Brand />
          </div>
          <div className="flex-1 overflow-y-auto px-3 pb-4">
            <Suspense fallback={<NavSkeleton />}>
              <SidebarNav />
            </Suspense>
          </div>
          <div className="flex items-center justify-between border-t border-glass-border px-5 py-4">
            <span className="text-xs font-semibold text-subtle">Theme</span>
            <ThemeToggle />
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-20 p-3 pb-0 sm:px-6 lg:pl-3">
        <div className="glass-strong flex h-16 items-center gap-2 rounded-xl px-3 sm:px-4">
          <Suspense fallback={<Skeleton className="size-10 rounded-full lg:hidden" />}>
            <MobileNavForUser />
          </Suspense>
          <div className="lg:hidden">
            <Brand compact />
          </div>
          <div className="flex-1" />
          <Suspense fallback={<Skeleton className="h-10 w-10 rounded-full sm:w-44" />}>
            <HeaderUser />
          </Suspense>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-7xl px-3 pt-6 pb-16 sm:px-6 lg:pl-3">
        {children}
      </main>
    </div>
  );
}

async function SidebarNav() {
  const user = await requireUser();
  return <NavLinks role={user.role} badges={await navBadges(user.role)} />;
}

async function MobileNavForUser() {
  const user = await requireUser();
  return <MobileNav role={user.role} badges={await navBadges(user.role)} />;
}

async function HeaderUser() {
  const user = await requireUser();
  return <UserMenu name={user.fullName} username={user.username} roleLabel={ROLE_INFO[user.role].label} />;
}

function NavSkeleton() {
  return (
    <div className="grid gap-2 px-1" aria-hidden>
      <Skeleton className="mx-2 mb-1 h-3 w-16" />
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-10 rounded-full" />
      ))}
    </div>
  );
}
