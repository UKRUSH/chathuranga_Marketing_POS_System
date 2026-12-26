"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import type { Permission } from "@/lib/auth/permissions";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Brand } from "./brand";
import { NavLinks } from "./nav-links";

/** Slide-in navigation drawer for phones and tablets (below the lg breakpoint). */
export function MobileNav({ permissions, badges, admin }: { admin?: boolean; permissions: Permission[]; badges?: Record<string, number> }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Close after navigating.
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex size-10 items-center justify-center rounded-lg text-foreground hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none lg:hidden"
        aria-label="Open menu"
        aria-expanded={open}
      >
        <Menu className="size-5" />
      </button>

      <dialog
        ref={dialogRef}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setOpen(false);
        }}
        className="m-0 h-dvh max-h-none w-[min(18rem,calc(100vw-3rem))] max-w-none bg-transparent p-0 text-foreground backdrop:bg-slate-950/50 open:animate-in lg:hidden"
      >
        <div className="flex h-full flex-col border-r border-nav-border bg-nav shadow-2xl">
          <div className="flex h-16 items-center justify-between px-4">
            <Brand tone="nav" />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex size-9 items-center justify-center rounded-lg text-nav-foreground hover:bg-nav-hover hover:text-nav-strong"
              aria-label="Close menu"
            >
              <X className="size-5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-3 py-3">
            <NavLinks admin={admin} permissions={permissions} badges={badges} onNavigate={() => setOpen(false)} />
          </div>
          <div className="flex items-center justify-between border-t border-nav-border px-4 py-3.5">
            <span className="text-xs font-medium text-nav-muted">Theme</span>
            <ThemeToggle tone="nav" />
          </div>
        </div>
      </dialog>
    </>
  );
}
