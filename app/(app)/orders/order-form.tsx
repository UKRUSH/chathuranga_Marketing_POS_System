"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CircleCheck, LoaderCircle, PackageSearch, Phone, Plus, Save, ScanLine, Search, Trash2, TriangleAlert, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { CustomerPick } from "@/lib/data/customers";
import type { OrderProduct } from "@/lib/data/orders";
import { peopleValue } from "@/lib/order-amounts";
import { formatDate, formatMoney } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { allowsFraction, formatQty, parseMoney, parseQuantity, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { initialFormState, type FormState } from "@/lib/validation";
import { quickCreateCustomer, searchCustomers } from "../customers/actions";
import type { orderPackageOptions } from "@/lib/inventory-packages";
import { prepareOrderPackage } from "./package-actions";
import { findOrderProductByCode, findOrderProducts } from "./actions";

export type OrderLine = { product: OrderProduct; quantity: string; unitPrice: string; discount: string };

export type OrderFormInitial = {
  peopleCount?: number;
  customer: CustomerPick | null;
  deliveryDate: string;
  deliveryAddress: string;
  areaId: string;
  contactPhone: string;
  notes: string;
  orderDiscount: string;
  lines: OrderLine[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const money = (s: string) => (s.trim() === "" ? 0 : parseMoney(s));

function lineMath(l: OrderLine) {
  const q = parseQuantity(l.quantity, l.product.unit);
  const price = parseMoney(l.unitPrice);
  const discount = money(l.discount);
  if (Number.isNaN(q) || Number.isNaN(price) || Number.isNaN(discount) || q <= 0) return null;
  const gross = round2(q * price);
  const total = round2(gross - discount);
  const floorEach = l.product.minSellingPrice ?? l.product.sellingPrice;
  return { q, gross, discount, total, floor: round2(q * floorEach), floorEach };
}

export function OrderForm({
  action,
  initial,
  areas,
  routes,
  minDate,
  packages,
  canCreateCustomer,
  isEdit,
  isConfirmed,
  cancelHref,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  initial: OrderFormInitial;
  areas: { id: string; label: string }[];
  routes?: { id: string; label: string; nextVisit: string | null }[];
  minDate: string;
  packages?: Awaited<ReturnType<typeof orderPackageOptions>>;
  canCreateCustomer: boolean;
  isEdit?: boolean;
  isConfirmed?: boolean;
  cancelHref: string;
}) {
  // Every input is controlled, so React's post-submit form reset keeps what was typed.
  const [state, formAction, pending] = useActionState(action, initialFormState);
  const errors = state.fieldErrors ?? {};

  const [customer, setCustomer] = useState<CustomerPick | null>(initial.customer);
  const [routeId, setRouteId] = useState("");
  const route = routes?.find(r => r.id === routeId);
  const [manualDate, setDeliveryDate] = useState(initial.deliveryDate);
  const deliveryDate = route?.nextVisit ?? manualDate;
  const [deliveryAddress, setDeliveryAddress] = useState(initial.deliveryAddress);
  const [areaId, setAreaId] = useState(initial.areaId);
  const [contactPhone, setContactPhone] = useState(initial.contactPhone);
  const [notes, setNotes] = useState(initial.notes);
  const [people,setPeople] = useState(String(initial.peopleCount ?? 1));
  const count = Number(people);
  const validCount = Number.isInteger(count) && count>0 && count<=1200;
  const [orderDiscount, setOrderDiscount] = useState(initial.orderDiscount);
  const [packageBusy, startPackage] = useTransition();
  const [lines, setLines] = useState<OrderLine[]>(initial.lines);

  function pickCustomer(c: CustomerPick) {
    setCustomer(c);
    setDeliveryAddress(c.address ?? "");
    setAreaId(c.areaId ?? "");
    setContactPhone(c.phone);
  }

  const totals = lines.reduce(
    (acc, l) => {
      const m = lineMath(l);
      if (!m) return acc;
      return { gross: acc.gross + m.gross, discount: acc.discount + m.discount, floor: acc.floor + m.floor };
    },
    { gross: 0, discount: 0, floor: 0 },
  );
  const od = money(orderDiscount);
  const total = round2(totals.gross - totals.discount - (Number.isNaN(od) ? 0 : od));
  const belowFloor = lines.length > 0 && total < round2(totals.floor);
  const short = lines.filter((l) => {
    const q = parseQuantity(l.quantity, l.product.unit);
    return !Number.isNaN(q) && q > l.product.available;
  });

  return (
    <form action={formAction} className="grid gap-6" noValidate>
      <input type="hidden" name="customerId" value={customer?.id ?? ""} />
      <input
        type="hidden"
        name="lines"
        value={JSON.stringify(lines.map((l) => ({ productId: l.product.id, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount })))}
      />
      {state.status === "error" && state.message && (
        <Alert variant="error" title="The order wasn't saved">
          {state.message}
        </Alert>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="grid content-start gap-6">
          <CustomerPanel
            customer={customer}
            onPick={pickCustomer}
            onClear={() => setCustomer(null)}
            error={errors.customerId?.[0]}
            areas={areas}
            canCreate={canCreateCustomer && !isEdit}
            locked={!!isEdit}
          />

          <Card className="animate-in">
            <CardHeader>
              <CardTitle>Products</CardTitle>
              <CardDescription>{isEdit ? "Scan or search. Available = warehouse stock not already reserved for other orders." : "Select a saved package or create a new one for this order."}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <Field id="peopleCount" label="Number of months">
                <Input type="number" min={1} step={1} required max={1200} name="months" id="peopleCount"
                  value={people} onChange={e=>setPeople(e.target.value)} aria-invalid={!validCount}/>
                <p className="mt-1 text-xs text-subtle">Prices and discounts are per month. One package is scheduled each month.</p>
              </Field>
              {packages && <PackagePicker options={packages} lines={lines} onChange={setLines}
                busy={packageBusy || pending} start={startPackage} />}
              {isEdit && <ProductAdder
                onAdd={(p) =>
                  setLines((prev) =>
                    prev.some((l) => l.product.id === p.id)
                      ? prev.map((l) => {
                          if (l.product.id !== p.id) return l;
                          const q = parseQuantity(l.quantity || "0", p.unit);
                          return Number.isNaN(q) ? l : { ...l, quantity: String(roundQty(q + 1)) };
                        })
                      : [...prev, { product: p, quantity: "1", unitPrice: p.sellingPrice.toFixed(2), discount: "" }],
                  )
                }
              />}
              {isEdit && lines.length === 0 && (
                <div className="surface-muted flex flex-col items-center gap-2 rounded-lg px-6 py-10 text-center text-sm text-subtle">
                  <PackageSearch className="size-7 text-primary" aria-hidden />
                  No products yet.
                </div>
              )}
              {lines.length > 0 && (
                <fieldset disabled={packageBusy} className="min-w-0">
                <ul className="grid gap-2">
                  {lines.map((l) => (
                    <LineRow
                      key={l.product.id}
                      line={l}
                      onChange={(patch) => setLines((prev) => prev.map((x) => (x.product.id === l.product.id ? { ...x, ...patch } : x)))}
                      onRemove={() => setLines((prev) => prev.filter((x) => x.product.id !== l.product.id))}
                    />
                  ))}
                </ul>
                </fieldset>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-6">
          <Card className="animate-in">
            <CardHeader>
              <CardTitle>Delivery</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              {routes && (
                <Field id="routeId" label="Delivery route" error={errors.routeId}
                  hint={route?.nextVisit ? "The first delivery uses the next route visit." : route ? "No upcoming visit. Choose a delivery date below." : undefined}>
                  <Select name="routeId" id="routeId" value={routeId} onChange={e=>setRouteId(e.target.value)}>
                    <option value="">Select a route</option>
                    {routes.map(r=><option key={r.id} value={r.id}>
                      {r.label} / {r.nextVisit ? formatDate(r.nextVisit) : "No upcoming visit"}
                    </option>)}
                  </Select>
                </Field>
              )}
              <Field id="deliveryDate" label="Delivery date" error={errors.deliveryDate} required>
                <Input id="deliveryDate" name="deliveryDate" type="date" min={minDate} readOnly={!!route?.nextVisit} value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} aria-invalid={!!errors.deliveryDate} />
              </Field>
              <Field id="contactPhone" label="Contact phone" error={errors.contactPhone} required>
                <Input id="contactPhone" name="contactPhone" type="tel" inputMode="tel" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} aria-invalid={!!errors.contactPhone} />
              </Field>
              <Field id="deliveryAddress" label="Delivery address" error={errors.deliveryAddress} required>
                <Textarea id="deliveryAddress" name="deliveryAddress" rows={2} value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} className="min-h-20" aria-invalid={!!errors.deliveryAddress} />
              </Field>
              <Field id="areaId" label="Area / route" error={errors.areaId}>
                <Select id="areaId" name="areaId" value={areaId} onChange={(e) => setAreaId(e.target.value)} aria-invalid={!!errors.areaId}>
                  <option value="">— No area —</option>
                  {areas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="notes" label="Notes for the delivery team" error={errors.notes}>
                <Textarea id="notes" name="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-16" placeholder="e.g. Call before arriving, back entrance" />
              </Field>
            </CardContent>
          </Card>

          <Card className="animate-in xl:sticky xl:top-24">
            <CardHeader>
              <CardTitle>Total</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              <div className="flex justify-between">
                <span className="text-subtle">Items ({lines.length})</span>
                <span className="tabular-nums">{formatMoney(totals.gross)}</span>
              </div>
              {totals.discount > 0 && (
                <div className="flex justify-between">
                  <span className="text-subtle">Line discounts</span>
                  <span className="text-destructive tabular-nums">−{formatMoney(totals.discount)}</span>
                </div>
              )}
              <Field id="orderDiscount" label="Discount per month (Rs)" error={errors.orderDiscount}>
                <Input id="orderDiscount" name="orderDiscount" inputMode="decimal" value={orderDiscount} onChange={(e) => setOrderDiscount(e.target.value)} placeholder="0.00" aria-invalid={!!errors.orderDiscount} />
              </Field>
              <div className="flex items-baseline justify-between border-t border-border pt-3">
                <span>Package per month</span>
                <span>{formatMoney(Math.max(total,0))}</span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">Total {validCount && "(x "+count+")"}</span>
                <span className={cn("text-2xl font-extrabold tabular-nums", belowFloor && "text-destructive")}>{validCount?formatMoney(peopleValue(Math.max(total,0),count)):"Enter month count"}</span>
              </div>
              {belowFloor && <p className="text-xs font-semibold text-destructive">Below the lowest allowed prices ({formatMoney(totals.floor)}). Reduce the discount.</p>}
              {short.length > 0 && (
                <p className="flex gap-1.5 text-xs font-semibold text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  Not enough stock for {short.length} product{short.length === 1 ? "" : "s"}. You can still confirm: what is in stock is reserved, and the rest is filled automatically when stock arrives.
                </p>
              )}
              <div className="mt-2 grid gap-2">
                <SubmitButton name="intent" value="confirm" size="lg" disabled={packageBusy || !validCount} pending={pending} pendingText="Saving…">
                  <CircleCheck /> {isConfirmed ? "Save changes" : "Confirm order"}
                </SubmitButton>
                {!isConfirmed && (
                  <SubmitButton name="intent" value="draft" variant="outline" disabled={packageBusy || !validCount} pending={pending} pendingText="Saving…">
                    <Save /> Save as draft
                  </SubmitButton>
                )}
                <Link href={cancelHref} className={buttonVariants({ variant: "ghost" })}>
                  Cancel
                </Link>
              </div>
              <p className="text-xs text-subtle">
                {isConfirmed ? "Saving re-checks stock and updates the reservation." : "Confirming reserves what is in stock so nobody else can sell it; anything missing waits for stock."}
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </form>
  );
}

/* ---------------- Customer ---------------- */

function CustomerPanel({
  customer,
  onPick,
  onClear,
  error,
  areas,
  canCreate,
  locked,
}: {
  customer: CustomerPick | null;
  onPick: (c: CustomerPick) => void;
  onClear: () => void;
  error?: string;
  areas: { id: string; label: string }[];
  canCreate: boolean;
  locked: boolean;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CustomerPick[]>([]);
  const [searched, setSearched] = useState(false);
  const [searching, startSearch] = useTransition();
  const [creating, setCreating] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (query.trim().length < 2) return;
    const t = setTimeout(
      () =>
        startSearch(async () => {
          setResults(await searchCustomers(query));
          setSearched(true);
        }),
      250,
    );
    return () => clearTimeout(t);
  }, [query]);

  if (customer) {
    return (
      <Card className="animate-in">
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="grid gap-0.5">
            <p className="text-xs font-bold tracking-wider text-primary uppercase">Customer</p>
            <p className="text-lg font-bold">{customer.businessName ?? customer.name}</p>
            <p className="flex flex-wrap items-center gap-2 text-sm text-subtle">
              {customer.businessName && <span>{customer.name}</span>}
              <span className="font-mono text-xs">{formatPhone(customer.phone)}</span>
              {customer.areaName && <span>· {customer.areaName}</span>}
              {!customer.isActive && <Badge variant="destructive">Inactive</Badge>}
            </p>
          </div>
          {!locked && (
            <Button variant="ghost" size="sm" onClick={onClear}>
              <X /> Change
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="animate-in">
      <CardHeader>
        <CardTitle>Who is calling?</CardTitle>
        <CardDescription>Type the caller&apos;s number (or name / shop). New callers can be added right here.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {error && <Alert variant="error">{error}</Alert>}
        {!creating && (
          <div className="relative">
            <Phone className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-primary" aria-hidden />
            <Input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearched(false);
                if (e.target.value.trim().length < 2) setResults([]);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (results.length === 1) onPick(results[0]);
                }
              }}
              placeholder="077 123 4567"
              aria-label="Find customer"
              autoComplete="off"
              autoFocus
              className="h-12 pl-11 text-base"
            />
            {searching && <LoaderCircle className="absolute top-1/2 right-4 size-4 -translate-y-1/2 animate-spin text-subtle" />}
          </div>
        )}
        {results.length > 0 && !creating && (
          <ul className="grid gap-1.5">
            {results.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => onPick(r)}
                  disabled={!r.isActive}
                  className="surface-muted flex w-full items-center justify-between gap-3 rounded-lg px-4 py-3 text-left hover:bg-accent disabled:opacity-50"
                >
                  <span className="grid min-w-0">
                    <span className="truncate font-semibold">{r.businessName ?? r.name}</span>
                    <span className="truncate text-xs text-subtle">
                      {r.businessName ? `${r.name} · ` : ""}
                      {r.address ?? "No address"}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-xs">{r.isActive ? formatPhone(r.phone) : "Inactive"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {searched && results.length === 0 && !creating && <p className="text-sm text-subtle">No customer found for “{query}”.</p>}
        {canCreate &&
          (creating ? (
            <QuickCustomer
              phone={/\d{6,}/.test(query) ? query : ""}
              areas={areas}
              onCreated={(c) => {
                setCreating(false);
                onPick(c);
              }}
              onCancel={() => setCreating(false)}
            />
          ) : (
            <Button variant={searched && results.length === 0 ? "primary" : "outline"} onClick={() => setCreating(true)} className="justify-self-start">
              <UserPlus /> New customer
            </Button>
          ))}
      </CardContent>
    </Card>
  );
}

function QuickCustomer({
  phone,
  areas,
  onCreated,
  onCancel,
}: {
  phone: string;
  areas: { id: string; label: string }[];
  onCreated: (c: CustomerPick) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState({ phone, name: "", nic: "", address: "", areaId: "" });
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [pending, start] = useTransition();
  const set = (k: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setValues((v) => ({ ...v, [k]: e.target.value }));

  function save() {
    start(async () => {
      const result = await quickCreateCustomer(values);
      if (result.ok) {
        toast.success(`${result.customer.businessName ?? result.customer.name} added (${result.customer.code}).`);
        onCreated(result.customer);
      } else {
        setErrors(result.fieldErrors ?? {});
        if (result.message) toast.error(result.message);
      }
    });
  }

  return (
    <div className="surface-muted grid gap-4 rounded-lg p-4 sm:grid-cols-2">
      <p className="text-sm font-bold sm:col-span-2">New customer</p>
      <Field id="qc-phone" label="Mobile" error={errors.phone} required>
        <Input id="qc-phone" type="tel" value={values.phone} onChange={set("phone")} aria-invalid={!!errors.phone} />
      </Field>
      <Field id="qc-name" label="Contact name" error={errors.name} required>
        <Input id="qc-name" value={values.name} onChange={set("name")} autoFocus aria-invalid={!!errors.name} />
      </Field>
      <Field id="qc-nic" label="NIC number" error={errors.nic} hint="9 digits followed by V or X, or 12 digits">
        <Input id="qc-nic" value={values.nic} onChange={set("nic")} autoCapitalize="characters" autoComplete="off" aria-invalid={!!errors.nic} />
      </Field>
      <Field id="qc-area" label="Area" error={errors.areaId}>
        <Select id="qc-area" value={values.areaId} onChange={set("areaId")}>
          <option value="">— No area —</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field id="qc-address" label="Address" error={errors.address} className="sm:col-span-2">
        <Textarea id="qc-address" value={values.address} onChange={set("address")} rows={2} className="min-h-16" />
      </Field>
      <div className="flex items-end justify-end gap-2 sm:col-span-2">
        <Button variant="ghost" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button onClick={save} disabled={pending}>
          {pending ? <LoaderCircle className="animate-spin" /> : <Plus />} Add customer
        </Button>
      </div>
    </div>
  );
}

/* ---------------- Products ---------------- */

function ProductAdder({ onAdd }: { onAdd: (p: OrderProduct) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<OrderProduct[]>([]);
  const [searching, startSearch] = useTransition();

  useEffect(() => {
    if (query.trim().length < 2) return;
    const t = setTimeout(() => startSearch(async () => setResults(await findOrderProducts(query))), 250);
    return () => clearTimeout(t);
  }, [query]);

  function add(p: OrderProduct) {
    onAdd(p);
    setQuery("");
    setResults([]);
  }

  return (
    <div className="relative">
      <ScanLine className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-primary" aria-hidden />
      <Input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          if (e.target.value.trim().length < 2) setResults([]);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (results.length === 1) return add(results[0]);
          const code = query.trim();
          if (!code) return;
          startSearch(async () => {
            const p = await findOrderProductByCode(code);
            if (p) add(p);
            else toast.error(`No product with barcode or SKU “${code}”.`);
          });
        }}
        placeholder="Scan a barcode, or type a product name / SKU"
        aria-label="Add product"
        autoComplete="off"
        className="pl-11"
      />
      {searching ? (
        <LoaderCircle className="absolute top-1/2 right-4 size-4 -translate-y-1/2 animate-spin text-subtle" />
      ) : (
        <Search className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-subtle/60" aria-hidden />
      )}
      {results.length > 0 && (
        <ul className="surface-raised absolute inset-x-0 top-full z-20 mt-2 grid max-h-80 overflow-y-auto rounded-lg p-1.5">
          {results.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => add(r)} className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm hover:bg-accent">
                <span className="grid min-w-0">
                  <span className="truncate font-medium">{r.name}</span>
                  <span className="font-mono text-[11px] text-subtle">{r.sku}</span>
                </span>
                <span className="grid shrink-0 text-right">
                  <span className="font-semibold tabular-nums">{formatMoney(r.sellingPrice)}</span>
                  <span className={cn("text-[11px]", r.available <= 0 ? "font-semibold text-destructive" : "text-subtle")}>
                    {r.available <= 0 ? "Out of stock" : `${formatQty(r.available, r.unit)} available`}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LineRow({ line, onChange, onRemove }: { line: OrderLine; onChange: (p: Partial<OrderLine>) => void; onRemove: () => void }) {
  const p = line.product;
  const m = lineMath(line);
  const q = parseQuantity(line.quantity, p.unit);
  const shortBy = !Number.isNaN(q) && q > p.available ? roundQty(q - p.available) : 0;
  const belowFloor = m ? m.total < m.floor : false;

  return (
    <li className={cn("surface-muted grid gap-3 rounded-lg p-3.5", (belowFloor || shortBy > 0) && "ring-1 ring-destructive/40")}>
      <div className="flex items-start justify-between gap-3">
        <div className="grid min-w-0 gap-0.5">
          <span className="truncate text-sm font-semibold">{p.name}</span>
          <span className="text-xs text-subtle">
            <span className="font-mono">{p.sku}</span> · list {formatMoney(p.sellingPrice)}
            {p.minSellingPrice != null ? ` · lowest ${formatMoney(p.minSellingPrice)}` : " · no discount"}
          </span>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label={`Remove ${p.name}`}>
          <Trash2 className="text-destructive" />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
        <label className="grid gap-1">
          <span className="text-[11px] font-semibold text-subtle">Qty ({p.unit})</span>
          <Input value={line.quantity} onChange={(e) => onChange({ quantity: e.target.value })} inputMode={allowsFraction(p.unit) ? "decimal" : "numeric"} aria-label={`Quantity for ${p.name}`} className="h-10 text-right tabular-nums" />
        </label>
        <label className="grid gap-1">
          <span className="text-[11px] font-semibold text-subtle">Unit price</span>
          <Input value={line.unitPrice} onChange={(e) => onChange({ unitPrice: e.target.value })} inputMode="decimal" aria-label={`Unit price for ${p.name}`} className="h-10 text-right tabular-nums" />
        </label>
        <label className="grid gap-1">
          <span className="text-[11px] font-semibold text-subtle">Discount (Rs)</span>
          <Input value={line.discount} onChange={(e) => onChange({ discount: e.target.value })} inputMode="decimal" placeholder="0" aria-label={`Discount for ${p.name}`} className="h-10 text-right tabular-nums" />
        </label>
        <div className="grid gap-1 text-right">
          <span className="text-[11px] font-semibold text-subtle">Line total</span>
          <span className={cn("flex h-10 items-center justify-end font-bold tabular-nums", belowFloor && "text-destructive")}>{m ? formatMoney(m.total) : "—"}</span>
        </div>
      </div>
      {(belowFloor || shortBy > 0) && (
        <div className="grid gap-1 text-xs font-semibold">
          {belowFloor && m && <p className="text-destructive">Below the lowest allowed price — minimum {formatMoney(m.floor)} for this line.</p>}
          {shortBy > 0 && (
            <p className="text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]">
              Only {formatQty(Math.max(p.available, 0), p.unit)} available — {formatQty(shortBy, p.unit)} will wait for stock.
            </p>
          )}
        </div>
      )}
    </li>
  );
}

type PackageOption = Awaited<ReturnType<typeof orderPackageOptions>>[number];
type BundleItem = { product: OrderProduct; quantity: string };

function PackagePicker({ options, lines, onChange, busy, start }: {
  options: PackageOption[];
  lines: OrderLine[];
  onChange: (lines: OrderLine[]) => void;
  busy: boolean;
  start: React.TransitionStartFunction;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [items, setItems] = useState<BundleItem[]>([]);
  const [id, setId] = useState("");
  const [saved, setSaved] = useState<PackageOption[]>([]);
  const choices = [...saved.filter(s=>!options.some(o=>o.id===s.id)), ...options];
  const selected = choices.find(o=>o.id===id);

  function addItem(product: OrderProduct) {
    setItems(prev=>prev.some(i=>i.product.id===product.id)
      ? prev.map(i=>i.product.id!==product.id ? i : {...i,quantity:String(roundQty((parseQuantity(i.quantity,product.unit)||0)+1))})
      : [...prev,{product,quantity:"1"}]);
  }

  function apply() {
    const contents = creating ? items.map(i=>({productId:i.product.id,quantity:i.quantity})) : selected?.lines;
    if (!contents?.length) return toast.error("Add products or select a package.");
    const quantities = new Map(lines.map(l=>[l.product.id,parseQuantity(l.quantity,l.product.unit)]));
    for (const item of contents) {
      const product = creating ? items.find(i=>i.product.id===item.productId)?.product : undefined;
      const qty = typeof item.quantity==="number" ? item.quantity : parseQuantity(item.quantity,product?.unit ?? "");
      const total = roundQty((quantities.get(item.productId) ?? 0)+qty);
      if (!(qty>0 && total>0 && total<=1000000)) return toast.error("Check product quantities before adding this package.");
      quantities.set(item.productId,total);
    }
    if (quantities.size>100) return toast.error("An order can have at most 100 products.");
    start(async()=>{
      try {
        const result = await prepareOrderPackage(creating
          ? {name,items:items.map(i=>({productId:i.product.id,quantity:i.quantity}))}
          : {id,version:selected!.version});
        if ("error" in result) return void toast.error(result.error);
        const {option, products} = result;
        const next = [...lines];
        for (const item of option.lines) {
          const product = products.find(p=>p.id===item.productId)!;
          const index = next.findIndex(l=>l.product.id===product.id);
          const quantity = String(quantities.get(product.id));
          if (index<0) next.push({product,quantity,unitPrice:product.sellingPrice.toFixed(2),discount:""});
          else next[index] = {...next[index],product,quantity};
        }
        onChange(next);
        if (creating) {
          setSaved(prev=>[option,...prev]);
          setName(""); setItems([]); setCreating(false);
        }
        setId("");
        toast.success(option.name + (creating ? " saved to Inventory and added to order." : " added to order."));
      } catch {
        toast.error("Could not verify the package. Check Inventory before retrying.");
      }
    });
  }

  return <fieldset disabled={busy} className="surface-muted grid min-w-0 gap-3 rounded-xl p-4"
    onKeyDown={e=>{if(e.key==="Enter" && e.target instanceof HTMLInputElement) e.preventDefault();}}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="text-sm">{creating ? "New package" : "Packages"}</strong>
      <Button size="sm" variant="outline" onClick={()=>setCreating(!creating)}>
        {creating ? "Saved packages" : <><Plus/>New package</>}
      </Button>
    </div>
    {creating ? <>
      <Input placeholder="Package name" aria-label="Package name" maxLength={100} value={name} onChange={e=>setName(e.target.value)}/>
      <ProductAdder onAdd={addItem}/>
      {items.map(({product,quantity})=><div key={product.id} className="flex items-center gap-2 text-sm">
        <span className="min-w-0 flex-1">{product.name} ({product.unit})</span>
        <Input className="w-24 text-right" aria-label={"Package quantity for "+product.name} inputMode="decimal" value={quantity}
          onChange={e=>setItems(items.map(i=>i.product.id===product.id?{...i,quantity:e.target.value}:i))}/>
        <Button size="icon-sm" variant="ghost" aria-label={"Remove "+product.name+" from package"}
          onClick={()=>setItems(items.filter(i=>i.product.id!==product.id))}><Trash2/></Button>
      </div>)}
      <p className="text-xs text-subtle">Saves these products and quantities to Inventory immediately, even if you cancel the order.</p>
      <Button className="justify-self-end" disabled={!name.trim() || !items.length} onClick={apply}><Save/>Save package &amp; add to order</Button>
    </> : choices.length ? <>
      <div className="flex flex-wrap gap-2">
        <Select aria-label="Saved package" className="min-w-0 flex-1" value={id} onChange={e=>setId(e.target.value)}>
          <option value="">Select a package</option>
          {choices.map(o=><option key={o.id} value={o.id}>PKG-{o.number} / {o.name}</option>)}
        </Select>
        <Button disabled={!selected} onClick={apply}><Plus/> Add package</Button>
      </div>
      {selected && <ul className="grid gap-1 text-sm">{selected.lines.map(l=><li className="flex justify-between gap-2" key={l.productId}>
        <span>{l.name}</span><strong>{formatQty(l.quantity,l.unit)}</strong>
      </li>)}</ul>}
    </> : <p className="text-sm text-subtle">Create a package to reuse a group of products.</p>}
  </fieldset>;
}
