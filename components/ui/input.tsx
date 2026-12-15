import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** 16 px text on phones: iOS zooms into any field smaller than that. */
export const fieldControlClass =
  "w-full min-w-0 rounded-lg border border-[color-mix(in_oklch,var(--border)_80%,var(--foreground))] bg-surface px-3.5 text-base text-foreground sm:text-sm shadow-xs transition-[border-color,box-shadow] outline-none placeholder:text-subtle/65 hover:border-[color-mix(in_oklch,var(--border)_55%,var(--foreground))] focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:bg-canvas disabled:opacity-70 aria-invalid:border-destructive aria-invalid:ring-destructive/15 dark:bg-input/40";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(fieldControlClass, "h-10", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(fieldControlClass, "min-h-24 py-2.5 leading-relaxed", className)} {...props} />;
}

export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <div className="relative">
      <select
        className={cn(fieldControlClass, "h-10 cursor-pointer appearance-none pr-10", className)}
        {...props}
      >
        {children}
      </select>
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-subtle"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </div>
  );
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label className={cn("text-[13px] font-semibold text-foreground", className)} {...props} />;
}
