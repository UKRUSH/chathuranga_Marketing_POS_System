"use client";

import { createContext, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, LoaderCircle, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { addDaysIso } from "@/lib/format";

type Filters = { q: string; category: string; stock: string; from: string; to: string };
const empty = { q: "", category: "", stock: "", from: "", to: "" };
const FilterContext = createContext<{
  values: Filters;
  update: (patch: Partial<Filters>, delay?: boolean) => void;
  busy: boolean;
} | null>(null);

export function InventoryFilters({ initial, children }: { initial: Filters; children: ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // Merge a quick category/date selection with text still waiting for the debounce.
  const values = typing || pending ? draft : initial;
  function update(patch: Partial<Filters>, delay = false) {
    clearTimeout(timer.current);
    const next = { ...values, ...patch };
    if (next.from && next.to && next.from > next.to) {
      if (patch.from) next.to = "";
      else next.from = "";
    }
    setDraft(next);
    setTyping(delay);
    function navigate() {
      setTyping(false);
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(next)) if (value) params.set(key, value);
      start(() => router.replace(params.size ? "/inventory?" + params : "/inventory", { scroll: false }));
    }
    if (delay) timer.current = setTimeout(navigate, 250);
    else navigate();
  }
  return <FilterContext.Provider value={{ values, update, busy: pending || typing }}>{children}</FilterContext.Provider>;
}

export function DateControls({ today }: { today: string }) {
  const { values: { from, to }, update, busy } = useContext(FilterContext)!;
  const presets = [
    { label: "All dates", start: "" },
    { label: "Today", start: today },
    { label: "Last 7 days", start: addDaysIso(today, -6) },
    { label: "This month", start: today.slice(0, 7) + "-01" },
  ];
  return (
    <section aria-label="Inventory dates" aria-busy={busy} className="surface grid gap-3 rounded-xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><CalendarDays className="size-4 text-primary" />Date range</h2>
          <div className="flex flex-wrap gap-1.5">
            {presets.map(({ label, start }) => {
              const end = start ? today : "";
              const active = from === start && to === end;
              return <Button key={label} size="sm" variant={active ? "primary" : "outline"} aria-pressed={active}
                onClick={() => update({ from: start, to: end })}>{label}</Button>;
            })}
          </div>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:w-auto">
          <label className="grid min-w-0 gap-1 text-xs font-semibold">From
            <Input type="date" name="from" value={from} onChange={e => update({ from: e.target.value })} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs font-semibold">To
            <Input type="date" name="to" value={to} onChange={e => update({ to: e.target.value })} />
          </label>
        </div>
      </div>
      <p className="text-xs text-subtle">Stock uses the last movement date. Waiting orders use the confirmation date. Quantities and values are current.</p>
    </section>
  );
}

export function StockControls({ categories, levels }: {
  categories: { id: string; label: string }[];
  levels: { key: string; label: string; count: number }[];
}) {
  const { values, update, busy } = useContext(FilterContext)!;
  return <>
    <div className="inv-toolbar grid grid-cols-[1fr_auto] gap-3 border-b border-border p-4 sm:p-5 md:grid-cols-[1fr_15rem_auto]">
      <div className="relative col-span-2 md:col-span-1">
        {busy ? <LoaderCircle aria-label="Filtering stock" className="absolute top-3 left-4 size-4 animate-spin text-primary" />
          : <Search className="pointer-events-none absolute top-3 left-4 size-4 text-subtle" aria-hidden />}
        <Input name="q" type="search" value={values.q} placeholder="Search name, SKU or barcode..." aria-label="Search stock" className="pl-11"
          onChange={e => update({ q: e.target.value }, !!e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) update({}); }} />
      </div>
      <Select name="category" value={values.category} aria-label="Category" onChange={e => update({ category: e.target.value })}>
        <option value="">All categories</option>
        {categories.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
      </Select>
      <Button variant="ghost" size="icon" aria-label="Clear filters" title="Clear filters" disabled={!Object.values(values).some(Boolean)} onClick={() => update(empty)}>
        <RotateCcw />
      </Button>
    </div>
    <div role="group" aria-label="Stock level" className="inv-chips flex flex-wrap gap-1.5 border-b border-border bg-[var(--surface-muted-bg)] px-4 py-2.5 sm:px-5">
      {levels.map(({key, label, count}) => (
        <button type="button" key={key} onClick={() => update({ stock: key })} aria-pressed={values.stock === key}
          className="inv-chip" data-kind={key || "all"} data-active={values.stock === key ? "" : undefined}>
          {key && <span className="inv-chip-dot" aria-hidden />}
          {label}<span className="inv-chip-count">{count}</span>
        </button>
      ))}
    </div>
  </>;
}
