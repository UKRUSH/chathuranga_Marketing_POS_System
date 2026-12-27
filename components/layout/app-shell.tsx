import { cache, Suspense, type ReactNode } from "react";
import { Brand } from "@/components/layout/brand";
import { NavigationTrail } from "@/components/back-link";
import { MobileNav } from "@/components/layout/mobile-nav";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { NavLinks } from "@/components/layout/nav-links";
import { UserMenu } from "@/components/layout/user-menu";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can, permissionsFor, ROLE_INFO, type Role } from "@/lib/auth/permissions";
import { viewerOf } from "@/lib/cache";
import * as cached from "@/lib/data/cached";

/** Menu counters, computed once per request for both the sidebar and the phone menu. */
const navBadges = cache(async (role: Role): Promise<Record<string, number>> => {
  if (!can(role, "inventory.view")) return {};
  const low = await cached.lowStockCount();
  return low ? { "/inventory": low } : {};
});

/**
 * Shell for every signed-in page: a fixed navy sidebar on desktop, a white top bar, and the
 * page on a soft grey canvas. The frame is static and prerendered; only the parts that depend
 * on who is signed in stream in behind <Suspense>.
 */
export default function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-nav-border bg-nav lg:flex">
        <div className="flex h-16 items-center px-5">
          <Brand tone="nav" />
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <Suspense fallback={<NavSkeleton />}>
            <SidebarNav />
          </Suspense>
        </div>
        <div className="flex items-center justify-between border-t border-nav-border px-5 py-3.5">
          <span className="text-xs font-medium text-nav-muted">Theme</span>
          <ThemeToggle tone="nav" />
        </div>
      </aside>

      <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-border bg-surface/95 px-3 sm:px-6">
        <Suspense fallback={<Skeleton className="size-10 rounded-lg lg:hidden" />}>
          <MobileNavForUser />
        </Suspense>
        <div className="lg:hidden">
          <Brand compact />
        </div>
        <div className="flex-1" />
        <Suspense fallback={<Skeleton className="size-10 rounded-lg" />}>
          <HeaderBell />
        </Suspense>
        <Suspense fallback={<Skeleton className="h-10 w-10 rounded-lg sm:w-44" />}>
          <HeaderUser />
        </Suspense>
      </header>

      <Suspense fallback={null}>
        <NavigationTrail />
      </Suspense>
      <main id="main" className="mx-auto w-full max-w-7xl px-3 pt-6 pb-16 sm:px-6 lg:px-8 lg:pt-8">
        {children}
      </main>
    </div>
  );
}

async function SidebarNav() {
  const user = await requireUser();
  return <NavLinks admin={user.role === "admin"} permissions={permissionsFor(user.role)} badges={await navBadges(user.role)} />;
}

async function MobileNavForUser() {
  const user = await requireUser();
  return <MobileNav admin={user.role === "admin"} permissions={permissionsFor(user.role)} badges={await navBadges(user.role)} />;
}

async function HeaderBell() {
  const user = await requireUser();
  // Cached snapshot; the live stream picks up from the moment it was read.
  const bell = await cached.notificationBell(viewerOf(user));
  return <NotificationBell initialItems={bell.items} initialUnread={bell.unread} since={bell.asOf} />;
}

async function HeaderUser() {
  const user = await requireUser();
  return <UserMenu name={user.fullName} username={user.username} roleLabel={ROLE_INFO[user.role].label} />;
}

function NavSkeleton() {
  return (
    <div className="grid gap-2 px-1" aria-hidden>
      <div className="mx-2 mb-1 h-3 w-16 animate-pulse rounded bg-nav-hover" />
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="h-9 animate-pulse rounded-lg bg-nav-hover" />
      ))}
    </div>
  );
}
