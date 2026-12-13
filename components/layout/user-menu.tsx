"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, LogOut, UserCog } from "lucide-react";
import { logout } from "@/app/actions/auth";
import { Avatar } from "@/components/ui/avatar";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { cn } from "@/lib/utils";

export function UserMenu({ name, roleLabel, username }: { name: string; roleLabel: string; username: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-2.5 rounded-full p-1 pr-2 transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none sm:pr-3"
      >
        <Avatar name={name} className="size-8" />
        <span className="hidden text-left leading-tight sm:grid">
          <span className="max-w-40 truncate text-sm font-semibold">{name}</span>
          <span className="text-[11px] font-semibold text-subtle">{roleLabel}</span>
        </span>
        <ChevronDown className={cn("hidden size-4 text-subtle transition-transform sm:block", open && "rotate-180")} />
      </button>

      {open && (
        <div
          role="menu"
          className="glass-strong animate-in absolute right-0 z-50 mt-2 w-64 rounded-2xl p-2"
        >
          <div className="flex items-center gap-3 px-3 py-2.5">
            <Avatar name={name} />
            <div className="grid min-w-0 leading-tight">
              <span className="truncate text-sm font-bold">{name}</span>
              <span className="truncate text-xs text-subtle">
                @{username} · {roleLabel}
              </span>
            </div>
          </div>
          <div className="my-1 h-px bg-glass-border" />
          <Link
            role="menuitem"
            href="/profile"
            onClick={() => setOpen(false)}
            className="flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-accent hover:text-accent-foreground"
          >
            <UserCog className="size-4" /> My profile &amp; security
          </Link>
          <div className="flex h-10 items-center justify-between px-3 text-sm font-medium">
            <span>Theme</span>
            <ThemeToggle />
          </div>
          <div className="my-1 h-px bg-glass-border" />
          <form action={logout}>
            <button
              role="menuitem"
              type="submit"
              className="flex h-10 w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold text-destructive hover:bg-destructive/10"
            >
              <LogOut className="size-4" /> Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
