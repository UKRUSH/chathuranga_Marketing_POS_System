"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/*
 * "Back" goes to the page the user came from. A small per-tab trail of visited pages (sessionStorage)
 * tells whether there is an earlier page inside the app; if not (a new tab, a shared link) it opens `href`.
 */
const KEY = "erp:trail";

function readTrail(): string[] {
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeTrail(trail: string[]) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(trail.slice(-50)));
  } catch {
    /* storage blocked: Back falls back to its link */
  }
}

/** Mounted once in the app shell: records each page the user opens in this tab. */
export function NavigationTrail() {
  const path = usePathname();
  useEffect(() => {
    const trail = readTrail();
    if (trail.at(-1) === path) return; // reload
    if (trail.at(-2) === path) trail.pop(); // went back
    else trail.push(path);
    writeTrail(trail);
  }, [path]);
  return null;
}

export function BackLink({ href, className, label = "Back" }: { href: string; className?: string; label?: string }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      className={buttonVariants({ variant: "ghost", size: "sm", className: cn("justify-self-start", className) })}
      onClick={(e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (readTrail().length > 1) {
          e.preventDefault();
          router.back();
        }
      }}
    >
      <ArrowLeft /> {label}
    </Link>
  );
}
