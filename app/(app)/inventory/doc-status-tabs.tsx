import Link from "next/link";
import { cn } from "@/lib/utils";

/** Status filter pills for document lists (server-rendered links). */
export function DocStatusTabs({ base, current, options }: { base: string; current: string; options: { value: string; label: string }[] }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
      {options.map((o) => (
        <Link
          key={o.value}
          href={o.value ? `${base}?status=${o.value}` : base}
          aria-current={current === o.value ? "true" : undefined}
          className={cn(
            "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
            current === o.value ? "bg-secondary text-secondary-foreground" : "glass-subtle text-subtle hover:text-foreground",
          )}
        >
          {o.label}
        </Link>
      ))}
    </div>
  );
}
