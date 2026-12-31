"use client";

import { useState, useTransition } from "react";
import { CircleCheck, PackageCheck, PackageX, TriangleAlert, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { formatQty, parseQuantity } from "@/lib/products";
import { checkUnloadSample, saveUnloadProducts } from "./actions";

type By = { name: string; at: Date } | null;

export type ProductRow = {
  productId: string; unit: string; name: string; sku: string | null;
  loaded: number; delivered: number; back: number;
  counted: number | null; missing: number; extra: number; by: By;
};

/** Delivery products: count what came back and check it in. Shows missing / extra per product. */
export function ProductCheck({ routeId, date, rows, canCheck }: { routeId: string; date: string; rows: ProductRow[]; canCheck: boolean }) {
  const key = (r: ProductRow) => r.productId + "|" + r.unit;
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [key(r), r.counted == null ? "" : String(r.counted)])));
  const [busy, start] = useTransition();
  const checked = rows.every((r) => r.counted != null);

  function save() {
    const counts: { productId: string; unit: string; counted: number }[] = [];
    for (const r of rows) {
      const text = (values[key(r)] ?? "").trim();
      const counted = text === "" ? Number.NaN : parseQuantity(text, r.unit);
      if (Number.isNaN(counted) || counted < 0) return void toast.error(`${r.name}: enter the counted quantity (0 if none came back).`);
      counts.push({ productId: r.productId, unit: r.unit, counted });
    }
    start(async () => {
      const res = await saveUnloadProducts(routeId, date, counts);
      if (res.ok) toast.success(res.message);
      else toast.error(res.error);
    });
  }

  return (
    <>
      <Table aria-label="Delivery products to come back">
        <THead>
          <TR>
            <TH>Product</TH>
            <TH className="text-right">Loaded</TH>
            <TH className="text-right">Delivered</TH>
            <TH className="text-right">Should come back</TH>
            <TH className="w-36 text-right">Counted</TH>
            <TH>Result</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map((r) => (
            <TR key={key(r)}>
              <TD><strong>{r.name}</strong>{r.sku && <span className="block font-mono text-xs text-subtle">{r.sku}</span>}</TD>
              <TD className="text-right tabular-nums">{formatQty(r.loaded, r.unit)}</TD>
              <TD className="text-right tabular-nums">{formatQty(r.delivered, r.unit)}</TD>
              <TD className="text-right text-lg font-extrabold tabular-nums text-primary">{formatQty(r.back, r.unit)}</TD>
              <TD className="text-right">
                {canCheck ? (
                  <Input
                    aria-label={`Counted ${r.name}`}
                    inputMode="decimal"
                    value={values[key(r)] ?? ""}
                    onChange={(e) => setValues((v) => ({ ...v, [key(r)]: e.target.value }))}
                    placeholder={String(r.back)}
                    className="ml-auto w-28 text-right tabular-nums"
                    disabled={busy}
                  />
                ) : r.counted != null ? <span className="font-semibold tabular-nums">{formatQty(r.counted, r.unit)}</span> : <span className="text-subtle">—</span>}
              </TD>
              <TD>
                {r.counted == null ? <Badge variant="muted">Not checked</Badge>
                  : r.missing > 0 ? <Badge variant="destructive">Missing {formatQty(r.missing, r.unit)}</Badge>
                  : r.extra > 0 ? <Badge variant="warning">Extra {formatQty(r.extra, r.unit)}</Badge>
                  : <Badge variant="success">OK</Badge>}
                {r.by && <span className="mt-0.5 block text-[11px] text-subtle">{r.by.name} · {formatDateTime(r.by.at)}</span>}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      {canCheck && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4 sm:px-6">
          <span className="text-xs text-subtle">Count each product as it comes off the vehicle, then check them in. A product counted short shows as missing.</span>
          <Button onClick={save} disabled={busy}>
            <PackageCheck /> {busy ? "Saving…" : checked ? "Update check" : "Check in to inventory"}
          </Button>
        </div>
      )}
    </>
  );
}

export type SampleRow = {
  id: string; number: number; customer: string; phone: string;
  lines: { productId: string; name: string; unit: string; quantity: number }[];
  state: "pending" | "returned" | "missing"; by: By;
};

/** Samples not delivered: each one is returned to inventory, or marked missing. */
export function SampleCheck({ routeId, date, rows, canCheck }: { routeId: string; date: string; rows: SampleRow[]; canCheck: boolean }) {
  const [busy, start] = useTransition();
  const [working, setWorking] = useState<string | null>(null);

  function act(s: SampleRow, result: "returned" | "missing") {
    const question = result === "returned"
      ? `Return SMP-${s.number} to inventory? Its products go back into stock and the sample shows as returned.`
      : `Mark SMP-${s.number} as missing? It stays open on the Samples page.`;
    if (!window.confirm(question)) return;
    setWorking(s.id);
    start(async () => {
      const res = await checkUnloadSample(routeId, date, s.id, result);
      setWorking(null);
      if (res.ok) toast.success(res.message);
      else toast.error(res.error);
    });
  }

  return (
    <Table aria-label="Samples to come back">
      <THead><TR><TH>Sample</TH><TH>Customer</TH><TH>Products</TH><TH>Result</TH>{canCheck && <TH className="text-right"><span className="sr-only">Check</span></TH>}</TR></THead>
      <TBody>
        {rows.map((s) => (
          <TR key={s.id}>
            <TD className="font-mono font-semibold">SMP-{s.number}</TD>
            <TD><strong>{s.customer}</strong><span className="block text-xs text-subtle">{s.phone}</span></TD>
            <TD>{s.lines.map((l) => <div key={l.productId} className="whitespace-nowrap">{l.name} <strong>× {formatQty(l.quantity, l.unit)}</strong></div>)}</TD>
            <TD>
              {s.state === "returned" ? <Badge variant="success"><CircleCheck /> Returned to inventory</Badge>
                : s.state === "missing" ? <Badge variant="destructive"><TriangleAlert /> Missing</Badge>
                : <Badge variant="muted">Not checked</Badge>}
              {s.by && <span className="mt-0.5 block text-[11px] text-subtle">{s.by.name} · {formatDateTime(s.by.at)}</span>}
            </TD>
            {canCheck && (
              <TD className="text-right">
                {s.state !== "returned" && (
                  <div className="flex justify-end gap-2">
                    <Button size="sm" onClick={() => act(s, "returned")} disabled={busy}>
                      <Undo2 /> {working === s.id ? "Saving…" : "Return to inventory"}
                    </Button>
                    {s.state !== "missing" && (
                      <Button size="sm" variant="destructive-outline" onClick={() => act(s, "missing")} disabled={busy}>
                        <PackageX /> Missing
                      </Button>
                    )}
                  </div>
                )}
              </TD>
            )}
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
