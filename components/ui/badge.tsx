import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const variants = {
  default: "bg-primary/14 text-primary ring-primary/25",
  success: "bg-success/15 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))] ring-success/30",
  warning: "bg-warning/20 text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))] ring-warning/40",
  destructive: "bg-destructive/12 text-destructive ring-destructive/25",
  muted: "bg-foreground/6 text-subtle ring-foreground/10",
  solid: "bg-secondary text-secondary-foreground ring-transparent",
} as const;

export type BadgeVariant = keyof typeof variants;

export function Badge({ className, variant = "default", ...props }: ComponentProps<"span"> & { variant?: BadgeVariant }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap ring-1 ring-inset [&_svg]:size-3",
        variants[variant],
        className,
      )}
      {...props}
    />
  );
}
