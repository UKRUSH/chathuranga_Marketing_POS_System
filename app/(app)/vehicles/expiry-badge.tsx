import { Badge } from "@/components/ui/badge";
import { expiryState } from "@/lib/delivery-labels";
import { formatDate } from "@/lib/format";

/** A document date with an "expired" / "due soon" flag. */
export function ExpiryDate({ date, today }: { date: string | null; today: string }) {
  const state = expiryState(date, today);
  if (state === "none") return <span className="text-subtle">—</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 whitespace-nowrap">
      <span className={state === "expired" ? "font-semibold text-destructive" : undefined}>{formatDate(date)}</span>
      {state === "expired" && <Badge variant="destructive">Expired</Badge>}
      {state === "soon" && <Badge variant="warning">Due soon</Badge>}
    </span>
  );
}
