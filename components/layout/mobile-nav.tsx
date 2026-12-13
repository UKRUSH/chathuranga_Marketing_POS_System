"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import type { Role } from "@/lib/auth/permissions";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Brand } from "./brand";
import { NavLinks } from "./nav-links";

/** Slide-in navigation drawer for phones and tablets (below the lg breakpoint). */
export function MobileNav({ role, badges }: { role: Role; badges?: Record<string, number> }) {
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
        className="flex size-10 items-center justify-center rounded-full text-foreground hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none lg:hidden"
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
        className="m-0 h-dvh max-h-none w-[min(20rem,calc(100vw-3rem))] max-w-none bg-transparent p-3 text-foreground backdrop:bg-black/35 backdrop:backdrop-blur-sm open:animate-in lg:hidden"
      >
        <div className="glass-strong flex h-full flex-col rounded-xl">
          <div className="flex items-center justify-between p-4">
            <Brand />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex size-9 items-center justify-center rounded-full text-subtle hover:bg-accent hover:text-accent-foreground"
              aria-label="Close menu"
            >
              <X className="size-5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-3 pb-4">
            <NavLinks role={role} badges={badges} onNavigate={() => setOpen(false)} />
          </div>
          <div className="flex items-center justify-between border-t border-glass-border p-4">
            <span className="text-xs font-semibold text-subtle">Theme</span>
            <ThemeToggle />
          </div>
        </div>
      </dialog>
    </>
  );
}
