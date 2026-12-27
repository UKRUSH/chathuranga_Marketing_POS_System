"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Camera, LoaderCircle, Save, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { CustomerPick } from "@/lib/data/customers";
import type { OpenDocument } from "@/lib/data/payments";
import type { PaymentMethod } from "@/lib/db/schema";
import { formatDate, formatMoney } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/payment-labels";
import { formatPhone } from "@/lib/phone";
import { parseMoney } from "@/lib/products";
import { resizeImage } from "@/lib/resize-image";
import { useFormAction } from "@/lib/use-form-action";
import { cn } from "@/lib/utils";
import { searchCustomers } from "../../customers/actions";
import { loadCustomerAccount, recordPayment } from "../actions";

const round2 = (n: number) => Math.round(n * 100) / 100;
const keyOf = (d: { kind: string; id: string }) => `${d.kind}:${d.id}`;

type Account = { balance: number; pending: number; creditLimit: number; documents: OpenDocument[] };

export function PaymentForm({ initialCustomer, preselect, office, initialAmount = "" }: { initialCustomer: CustomerPick | null; preselect: string | null; office: boolean; initialAmount?: string }) {
  const [state, formAction, pending, formKey] = useFormAction(recordPayment);
  const [customer, setCustomer] = useState<CustomerPick | null>(initialCustomer);
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, startLoading] = useTransition();
  const [method, setMethod] = useState<PaymentMethod>((state.values?.method as PaymentMethod) || "cash");
  const [amount, setAmount] = useState(state.values?.amount ?? initialAmount);
  const [manual, setManual] = useState<Record<string, string> | null>(null);
  const [slip, setSlip] = useState<Blob | null>(null);
  const [slipPreview, setSlipPreview] = useState<string | null>(null);
  const errors = state.fieldErrors ?? {};

  useEffect(() => {
    if (!customer) return;
    startLoading(async () => setAccount(await loadCustomerAccount(customer.id)));
  }, [customer]);

  // Oldest first, but a document chosen on the way in (from an invoice or order page) goes first.
  const targetOrder=preselect?.startsWith("order:") && customer?.id===initialCustomer?.id ? preselect.slice(6) : null;
  const docs = useMemo(() => {
    const list = account?.documents ?? [];
    if (targetOrder) return list.filter(d=>keyOf(d)===preselect);
    return preselect ? [...list.filter((d) => keyOf(d) === preselect), ...list.filter((d) => keyOf(d) !== preselect)] : list;
  }, [account, preselect,targetOrder]);
  const amountValue = parseMoney(amount.trim() || "0");
  const auto = useMemo(() => {
    let left = Number.isNaN(amountValue) ? 0 : round2(amountValue);
    const result: Record<string, string> = {};
    for (const d of docs) {
      const take = round2(Math.min(left, Math.max(0, d.due)));
      if (take > 0) result[keyOf(d)] = take.toFixed(2);
      left = round2(left - take);
    }
    return result;
  }, [docs, amountValue]);
  const allocation = manual ?? auto;
  const allocated = round2(Object.values(allocation).reduce((s, v) => s + (Number.isNaN(parseMoney(v || "0")) ? 0 : parseMoney(v || "0")), 0));
  const advance = Number.isNaN(amountValue) ? 0 : round2(amountValue - allocated);
  const overAllocated = advance < -0.005;
  const docProblem = docs.some((d) => {
    const v = parseMoney(allocation[keyOf(d)] || "0");
    return Number.isNaN(v) || v < 0 || v > d.due + 0.005;
  });

  async function pickSlip(file: File | undefined) {
    if (!file) return;
    try {
      const blob = await resizeImage(file);
      setSlip(blob);
      setSlipPreview(URL.createObjectURL(blob));
    } catch {
      toast.error("Couldn't read that photo. Try another.");
    }
  }

  function submit(formData: FormData) {
    if(targetOrder) formData.set("targetOrder",targetOrder);
    formData.set("allocations", JSON.stringify(docs.map((d) => ({ kind: d.kind, id: d.id, amount: allocation[keyOf(d)] ?? "" }))));
    if (slip && (method === "bank_transfer" || method === "cheque")) formData.set("slip", slip, slip.type === "image/webp" ? "slip.webp" : "slip.jpg");
    formAction(formData);
  }

  return (
    <form key={formKey} action={submit} className="grid gap-6" noValidate>
      {state.status === "error" && state.message && <Alert variant="error">{state.message}</Alert>}
      <Card className="animate-in">
        <CardHeader>
          <CardTitle>Customer</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <input type="hidden" name="customerId" value={customer?.id ?? ""} />
          {customer ? (
            <div className="surface-muted flex items-center justify-between gap-3 rounded-lg px-4 py-3">
              <div className="grid leading-tight">
                <span className="font-semibold">{customer.businessName ?? customer.name}</span>
                <span className="text-xs text-subtle">
                  <span className="font-mono">{customer.code}</span> · {formatPhone(customer.phone)}
                </span>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  setCustomer(null);
                  setAccount(null);
                  setManual(null);
                }}
                aria-label="Choose another customer"
              >
                <X />
              </Button>
            </div>
          ) : (
            <CustomerSearch onPick={setCustomer} error={errors.customerId?.[0]} />
          )}
          {loading && <LoaderCircle className="size-4 animate-spin text-subtle" aria-label="Loading account" />}
          {account && (
            <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <Stat label="Owes" value={formatMoney(Math.max(0, account.balance))} strong={account.balance > 0} />
              <Stat label="In credit" value={account.balance < 0 ? formatMoney(-account.balance) : "—"} />
              <Stat label="Awaiting verification" value={account.pending ? formatMoney(account.pending) : "—"} />
              <Stat label="Credit limit" value={account.creditLimit ? formatMoney(account.creditLimit) : "Cash only"} />
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="animate-in">
        <CardHeader>
          <CardTitle>Payment</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5">
          <input type="hidden" name="method" value={method} />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Method">
            {(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={method === m}
                onClick={() => setMethod(m)}
                className={cn("grid rounded-lg border px-3 py-2.5 text-left text-sm", method === m ? "border-primary bg-primary/10" : "border-border hover:bg-accent")}
              >
                <span className={cn("font-semibold", method === m && "text-primary")}>{PAYMENT_METHODS[m].label}</span>
                <span className="text-[11px] text-subtle">{PAYMENT_METHODS[m].hint}</span>
              </button>
            ))}
          </div>
          {!office && method === "cash" && <p className="-mt-2 text-xs text-subtle">Cash you collect is added to your cash in hand — hand it over to the office.</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="amount" label="Amount received (Rs)" error={errors.amount} required>
              <Input
                id="amount"
                name="amount"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setManual(null);
                }}
                inputMode="decimal"
                className="h-11 text-right text-base font-bold tabular-nums"
                aria-invalid={!!errors.amount}
              />
            </Field>
            {(method === "bank_transfer" || method === "cheque") && (
              <Field id="bankName" label="Bank" error={errors.bankName} required>
                <Input id="bankName" name="bankName" defaultValue={state.values?.bankName} placeholder="e.g. Commercial Bank" aria-invalid={!!errors.bankName} />
              </Field>
            )}
            {(method === "bank_transfer" || method === "card") && (
              <Field id="referenceNo" label={method === "card" ? "Approval code" : "Transfer reference"} error={errors.referenceNo} required={method === "bank_transfer"}>
                <Input id="referenceNo" name="referenceNo" defaultValue={state.values?.referenceNo} aria-invalid={!!errors.referenceNo} />
              </Field>
            )}
            {method === "cheque" && (
              <>
                <Field id="chequeNo" label="Cheque number" error={errors.chequeNo} required>
                  <Input id="chequeNo" name="chequeNo" inputMode="numeric" defaultValue={state.values?.chequeNo} aria-invalid={!!errors.chequeNo} />
                </Field>
                <Field id="chequeDate" label="Date on the cheque" error={errors.chequeDate} required>
                  <Input id="chequeDate" name="chequeDate" type="date" defaultValue={state.values?.chequeDate} aria-invalid={!!errors.chequeDate} />
                </Field>
              </>
            )}
          </div>
          {(method === "bank_transfer" || method === "cheque") && (
            <div className="flex flex-wrap items-center gap-3">
              <label className={buttonVariants({ variant: "outline", size: "sm", className: "cursor-pointer" })}>
                <Camera /> {slip ? "Change photo" : method === "cheque" ? "Photo of the cheque" : "Photo of the bank slip"}
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => void pickSlip(e.target.files?.[0])} />
              </label>
              {slipPreview && (
                // eslint-disable-next-line @next/next/no-img-element -- local preview of the photo being uploaded
                <img src={slipPreview} alt="Slip preview" className="h-16 rounded-md border border-border object-cover" />
              )}
            </div>
          )}
          <Field id="notes" label="Notes">
            <Textarea id="notes" name="notes" rows={2} className="min-h-14" defaultValue={state.values?.notes} />
          </Field>
        </CardContent>
      </Card>

      {account && (
        <Card className="animate-in overflow-hidden">
          <CardHeader className="pb-4 sm:pb-4">
            <CardTitle>What it pays</CardTitle>
            <CardDescription>{targetOrder?"This payment applies only to the selected order. Enter the amount collected this month.":"Filled oldest first. Unallocated amounts stay on the account as an advance."}</CardDescription>
          </CardHeader>
          {docs.length === 0 ? (
            <p className="border-t border-border px-5 py-4 text-sm text-subtle sm:px-6">{targetOrder?"No balance available for this order.":"Nothing is due. The payment will be an advance."}</p>
          ) : (
            <div className="overflow-x-auto border-t border-border">
              <table className="w-full text-sm">
                <thead className="bg-canvas/70 text-left text-[11px] tracking-[0.06em] text-subtle uppercase">
                  <tr>
                    <th className="px-4 py-2.5 first:pl-6">Document</th>
                    <th className="px-4 py-2.5 text-right">Value</th>
                    <th className="px-4 py-2.5 text-right">Paid</th>
                    <th className="px-4 py-2.5 text-right">Due</th>
                    <th className="px-4 py-2.5 text-right last:pr-6">Pay now</th>
                  </tr>
                </thead>
                <tbody>
                  {docs.map((d) => {
                    const k = keyOf(d);
                    const v = parseMoney(allocation[k] || "0");
                    const bad = Number.isNaN(v) || v > d.due + 0.005;
                    return (
                      <tr key={k} className="border-t border-border">
                        <td className="px-4 py-2.5 first:pl-6">
                          <span className="font-mono font-semibold">{d.number}</span>
                          <span className="block text-xs text-subtle">
                            {d.kind === "sale" ? "POS invoice" : "Delivered order"} · {formatDate(d.date)}
                            {d.pending > 0 && <Badge variant="warning" className="ml-1">{formatMoney(d.pending)} awaiting</Badge>}
                          </span>
                          {d.plan && (
                            <span className="mt-1 flex flex-wrap items-center gap-1 text-xs">
                              <Badge variant={d.plan.overdueAmount > 0 ? "destructive" : "default"}>
                                {d.plan.overdueAmount > 0 ? `${formatMoney(d.plan.overdueAmount)} overdue` : `Installments ${d.plan.paidCount}/${d.plan.count} paid`}
                              </Badge>
                              {d.plan.next && (
                                <span className="text-subtle">
                                  Next: #{d.plan.next.seq} · {formatMoney(d.plan.next.left)} due {formatDate(d.plan.next.dueDate)}
                                </span>
                              )}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(d.amount - d.returned)}</td>
                        <td className="px-4 py-2.5 text-right text-subtle tabular-nums">{formatMoney(d.paid)}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatMoney(d.due)}</td>
                        <td className="px-4 py-2.5 text-right last:pr-6">
                          <Input
                            aria-label={`Pay ${d.number}`}
                            value={allocation[k] ?? ""}
                            onChange={(e) => setManual({ ...allocation, [k]: e.target.value })}
                            inputMode="decimal"
                            placeholder="0.00"
                            aria-invalid={bad}
                            className="ml-auto h-9 w-28 text-right tabular-nums"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <CardFooter className="justify-between">
            <span className={cn("text-sm", overAllocated && "font-semibold text-destructive")}>
              Allocated {formatMoney(allocated)}
              {targetOrder && advance>0.005 && " / Allocate the entire payment to this order"}
              {!targetOrder && advance > 0.005 && ` · ${formatMoney(advance)} kept as an advance`}
              {overAllocated && " — more than the amount received"}
            </span>
            {manual && (
              <Button variant="ghost" size="sm" onClick={() => setManual(null)}>
                Re-fill oldest first
              </Button>
            )}
          </CardFooter>
        </Card>
      )}

      <div className="flex justify-end gap-2">
        <Link href="/payments" className={buttonVariants({ variant: "ghost" })}>
          Cancel
        </Link>
        <SubmitButton pending={pending} pendingText="Saving…" disabled={!customer || (!!targetOrder && (loading || !docs.length || advance!==0)) || overAllocated || docProblem || !(amountValue > 0)}>
          <Save /> Save payment
        </SubmitButton>
      </div>
    </form>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="surface-muted grid rounded-lg px-3 py-2">
      <span className="text-[11px] text-subtle">{label}</span>
      <span className={cn("font-semibold tabular-nums", strong && "text-destructive")}>{value}</span>
    </div>
  );
}

function CustomerSearch({ onPick, error }: { onPick: (c: CustomerPick) => void; error?: string }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CustomerPick[]>([]);
  const [searching, start] = useTransition();
  useEffect(() => {
    if (query.trim().length < 2) return;
    const timer = setTimeout(() => start(async () => setResults(await searchCustomers(query))), 250);
    return () => clearTimeout(timer);
  }, [query]);
  return (
    <div className="grid gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Phone, name, shop or code…" aria-label="Find customer" className="pl-11" aria-invalid={!!error} autoFocus />
        {searching && <LoaderCircle className="absolute top-1/2 right-4 size-4 -translate-y-1/2 animate-spin text-subtle" />}
      </div>
      {error && <p className="text-xs font-medium text-destructive">{error}</p>}
      {query.trim().length >= 2 && (
        <ul className="grid max-h-64 gap-1 overflow-y-auto">
          {results.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onPick(c)} className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-accent">
                <span className="grid min-w-0 leading-tight">
                  <span className="truncate font-semibold">{c.businessName ?? c.name}</span>
                  <span className="truncate text-xs text-subtle">{formatPhone(c.phone)}</span>
                </span>
                <span className="font-mono text-xs text-subtle">{c.code}</span>
              </button>
            </li>
          ))}
          {!searching && results.length === 0 && <li className="px-3 py-2 text-sm text-subtle">No customer found.</li>}
        </ul>
      )}
    </div>
  );
}
