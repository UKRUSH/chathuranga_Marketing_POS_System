import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonVariants } from "./button";

/** Server-rendered pager. `hrefFor(page)` builds each link so filters stay in the URL. */
export function Pagination({
  page,
  pageSize,
  total,
  hrefFor,
}: {
  page: number;
  pageSize: number;
  total: number;
  hrefFor: (page: number) => string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-col items-center justify-between gap-3 border-t border-glass-border px-5 py-4 text-sm sm:flex-row sm:px-6"
    >
      <p className="text-subtle">
        Showing <span className="font-semibold text-foreground">{from}</span>–
        <span className="font-semibold text-foreground">{to}</span> of{" "}
        <span className="font-semibold text-foreground">{total}</span>
      </p>
      <div className="flex items-center gap-2">
        {page > 1 ? (
          <Link href={hrefFor(page - 1)} className={buttonVariants({ variant: "outline", size: "sm" })} rel="prev">
            <ChevronLeft /> Previous
          </Link>
        ) : (
          <span className={buttonVariants({ variant: "outline", size: "sm", className: "pointer-events-none opacity-45" })}>
            <ChevronLeft /> Previous
          </span>
        )}
        <span className="px-2 text-xs font-semibold text-subtle">
          Page {page} / {pages}
        </span>
        {page < pages ? (
          <Link href={hrefFor(page + 1)} className={buttonVariants({ variant: "outline", size: "sm" })} rel="next">
            Next <ChevronRight />
          </Link>
        ) : (
          <span className={buttonVariants({ variant: "outline", size: "sm", className: "pointer-events-none opacity-45" })}>
            Next <ChevronRight />
          </span>
        )}
      </div>
    </nav>
  );
}
