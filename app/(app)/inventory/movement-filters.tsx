import Link from "next/link";
import { RotateCcw, Search } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { MOVEMENT_LABELS } from "@/lib/inventory-labels";
import { LiveForm } from "@/components/live-form";

/** GET filter bar for ledger views. */
export function MovementFilters({
  action,
  values,
  withSearch,
  today,
}: {
  action: string;
  values: { q?: string; type?: string; from?: string; to?: string };
  withSearch?: boolean;
  today: string;
}) {
  const filtered = Boolean(values.q || values.type || values.from || values.to);
  return (
    <LiveForm
      action={action}
      className={`grid gap-3 border-b border-border p-4 sm:p-5 md:grid-cols-2 ${withSearch ? "xl:grid-cols-[1.3fr_1fr_0.8fr_0.8fr_auto]" : "xl:grid-cols-[1fr_0.8fr_0.8fr_auto]"}`}
    >
      {withSearch && (
        <div className="grid gap-1.5">
          <Label htmlFor="mq" className="text-xs">
            Search
          </Label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input id="mq" name="q" type="search" defaultValue={values.q} placeholder="Product, SKU, GRN/ADJ number, note…" className="pl-11" />
          </div>
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="mtype" className="text-xs">
          Movement
        </Label>
        <Select id="mtype" name="type" defaultValue={values.type}>
          <option value="">All movements</option>
          {Object.entries(MOVEMENT_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="mfrom" className="text-xs">
          From
        </Label>
        <Input id="mfrom" name="from" type="date" max={today} defaultValue={values.from} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="mto" className="text-xs">
          To
        </Label>
        <Input id="mto" name="to" type="date" max={today} defaultValue={values.to} />
      </div>
      <div className="flex items-end gap-2">
        <Button type="submit" variant="secondary" className="h-11 flex-1 xl:flex-none">
          Apply
        </Button>
        {filtered && (
          <Link href={action} className={buttonVariants({ variant: "ghost", size: "icon", className: "size-11" })} aria-label="Clear filters" title="Clear filters">
            <RotateCcw />
          </Link>
        )}
      </div>
    </LiveForm>
  );
}
