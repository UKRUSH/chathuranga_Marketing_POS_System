import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { TableLabels } from "./table-labels";

/**
 * On phones (under 640 px) each row becomes a card: the first cell is the title and every other
 * cell shows its column heading beside the value. Pass `mobile="scroll"` for grids that only make
 * sense as a grid (e.g. a permission matrix) — they keep sideways scrolling instead.
 */
export function Table({ className, mobile = "cards", ...props }: ComponentProps<"table"> & { mobile?: "cards" | "scroll" }) {
  return (
    <div className="rt relative w-full overflow-x-auto" data-mobile={mobile}>
      <table className={cn("w-full caption-bottom text-sm", className)} {...props} />
      {mobile === "cards" && <TableLabels />}
    </div>
  );
}

export function THead({ className, ...props }: ComponentProps<"thead">) {
  return <thead className={cn("bg-canvas/70 [&_tr]:border-b [&_tr]:border-border", className)} {...props} />;
}

export function TBody({ className, ...props }: ComponentProps<"tbody">) {
  return <tbody className={cn("[&_tr:last-child]:border-0", className)} {...props} />;
}

export function TR({ className, ...props }: ComponentProps<"tr">) {
  return (
    <tr
      className={cn("border-b border-border transition-colors hover:bg-canvas/80", className)}
      {...props}
    />
  );
}

export function TH({ className, ...props }: ComponentProps<"th">) {
  return (
    <th
      className={cn(
        "h-10 px-4 text-left align-middle text-[11px] font-semibold tracking-[0.06em] whitespace-nowrap text-subtle uppercase first:pl-6 last:pr-6",
        className,
      )}
      {...props}
    />
  );
}

export function TD({ className, ...props }: ComponentProps<"td">) {
  return <td className={cn("px-4 py-3.5 align-middle first:pl-6 last:pr-6", className)} {...props} />;
}
