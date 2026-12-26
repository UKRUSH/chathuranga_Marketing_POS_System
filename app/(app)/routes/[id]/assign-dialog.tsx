"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, LoaderCircle, Search, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { AssignableCustomer } from "@/lib/data/routes";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { assignCustomersToRoute, findAssignableCustomers } from "../actions";

/** "Add existing customers" — search, tick several, add them to the end of the route. */
export function AssignCustomersButton({ routeId, routeName }: { routeId: string; routeName: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Users /> Add existing customers
      </Button>
      {open && <AssignDialog routeId={routeId} routeName={routeName} onClose={() => setOpen(false)} />}
    </>
  );
}

function AssignDialog({ routeId, routeName, onClose }: { routeId: string; routeName: string; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<AssignableCustomer[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<Map<string, AssignableCustomer>>(new Map());
  const [saving, startSaving] = useTransition();
  const latest = useRef(0);

  useEffect(() => {
    const ticket = ++latest.current;
    const timer = setTimeout(
      async () => {
        setSearching(true);
        try {
          const rows = await findAssignableCustomers(routeId, q);
          if (ticket === latest.current) setResults(rows);
        } catch {
          if (ticket === latest.current) toast.error("Couldn't search customers. Try again.");
        } finally {
          if (ticket === latest.current) setSearching(false);
        }
      },
      q ? 250 : 0,
    );
    return () => clearTimeout(timer);
  }, [q, routeId]);

  function toggle(c: AssignableCustomer) {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(c.id)) next.delete(c.id);
      else next.set(c.id, c);
      return next;
    });
  }

  function save() {
    startSaving(async () => {
      const result = await assignCustomersToRoute(routeId, [...selected.keys()]);
      if (result.status === "error") {
        toast.error(result.message ?? "Couldn't add the customers.");
        return;
      }
      if (result.message) toast.success(result.message);
      onClose();
    });
  }

  const moving = [...selected.values()].filter((c) => c.routeId).length;
  const allShownSelected = !!results?.length && results.every((r) => selected.has(r.id));

  return (
    <Dialog
      open
      onClose={() => !saving && onClose()}
      title={`Add customers to "${routeName}"`}
      description="They're added as the last stops, in the order you tick them. You can reorder them afterwards."
      className="max-w-2xl"
    >
      <div className="grid gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Phone, name, shop or code…"
            aria-label="Search customers"
            className="pl-11"
            autoFocus
            autoComplete="off"
          />
          {searching && <LoaderCircle className="absolute top-1/2 right-4 size-4 -translate-y-1/2 animate-spin text-subtle" aria-label="Searching" />}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-subtle">
          <span>{q ? "Matching customers not on this route" : "Active customers on no route yet — search to find anyone else"}</span>
          {!!results?.length && (
            <button
              type="button"
              className="font-semibold text-primary hover:underline"
              onClick={() =>
                setSelected((prev) => {
                  const next = new Map(prev);
                  for (const r of results) {
                    if (allShownSelected) next.delete(r.id);
                    else next.set(r.id, r);
                  }
                  return next;
                })
              }
            >
              {allShownSelected ? "Untick all shown" : "Tick all shown"}
            </button>
          )}
        </div>

        <ul className="surface-muted grid max-h-[min(24rem,50vh)] divide-y divide-border overflow-y-auto rounded-xl border border-border" aria-label="Customers">
          {results === null ? (
            <li className="flex items-center justify-center gap-2 px-4 py-10 text-sm text-subtle">
              <LoaderCircle className="size-4 animate-spin" aria-hidden /> Loading customers…
            </li>
          ) : results.length === 0 ? (
            <li className="px-4 py-10 text-center text-sm text-subtle">{q ? "No customers match. Check the spelling or number." : "Every active customer is already on a route. Search to move someone."}</li>
          ) : (
            results.map((c) => {
              const on = selected.has(c.id);
              return (
                <li key={c.id}>
                  <label className={cn("flex cursor-pointer items-start gap-3 px-4 py-2.5 transition-colors hover:bg-canvas/70", on && "bg-primary/8")}>
                    <input type="checkbox" checked={on} onChange={() => toggle(c)} className="sr-only" />
                    <span
                      aria-hidden
                      className={cn(
                        "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                        on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface",
                      )}
                    >
                      {on && <Check className="size-3.5" />}
                    </span>
                    <span className="grid min-w-0 flex-1 gap-0.5 leading-tight">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold">{c.businessName ?? c.name}</span>
                        <span className="font-mono text-[11px] text-subtle">{c.code}</span>
                        {!c.isActive && <Badge variant="muted">Inactive</Badge>}
                        {c.routeName && <Badge variant="warning">On {c.routeCode} {c.routeName} — will move</Badge>}
                      </span>
                      <span className="truncate text-xs text-subtle">
                        {c.businessName ? `${c.name} · ` : ""}
                        {formatPhone(c.phone)}
                        {c.areaName ? ` · ${c.areaName}` : ""}
                        {c.address ? ` · ${c.address}` : ""}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })
          )}
        </ul>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-subtle" aria-live="polite">
            {selected.size ? (
              <>
                <strong className="text-foreground tabular-nums">{selected.size}</strong> selected
                {moving ? ` · ${moving} will move from another route` : ""}
                {" · "}
                <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setSelected(new Map())}>
                  Clear
                </button>
              </>
            ) : (
              "Tick the customers to add."
            )}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving || selected.size === 0}>
              {saving ? <LoaderCircle className="animate-spin" /> : <UserPlus />}
              Add {selected.size || ""} to route
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
