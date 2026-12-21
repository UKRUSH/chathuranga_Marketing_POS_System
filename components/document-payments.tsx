import Link from "next/link";
import { Plus, Undo2, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { documentPayments } from "@/lib/data/payments";
import { formatDate, formatMoney } from "@/lib/format";
import { payState, PAYMENT_METHODS, PAYMENT_STATUS } from "@/lib/payment-labels";
import { cn } from "@/lib/utils";
import { InstallmentPlanCard } from "./installment-plan-card";

/** Paid / due, the payments against it and any returns — for an invoice or an order page. */
export async function DocumentPayments({
  kind,
  id,
  number,
  customerId,
  user,
  returnable,
}: {
  kind: "sale" | "order";
  id: string;
  number: string;
  customerId: string | null;
  user: CurrentUser;
  returnable: boolean;
}) {
  const canSee = can(user.role, "payments.view") || can(user.role, "payments.collect");
  if (!canSee) return null;
  const data = await documentPayments(kind, id);
  if (!data || data.amount <= 0) return null;
  const state = payState(data);
  const canPay = customerId && data.due > 0.005 && (can(user.role, "payments.manage") || can(user.role, "payments.collect"));
  // Balance left after each payment, in the order they came in (rejected / voided ones don't count).
  let running = data.amount - data.returned;
  const leftAfter = new Map<string, number>();
  for (const a of data.allocations) {
    if (a.status === "confirmed" || a.status === "pending") running = Math.round((running - a.amount) * 100) / 100;
    leftAfter.set(a.id, running);
  }
  const showLeft = data.refunds.length === 0 && data.allocations.length > 0;
  return (
    <>
    <Card className="animate-in" id="payments">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <CardTitle className="flex items-center gap-2">
          <Wallet className="size-4 text-primary" aria-hidden /> Payment <Badge variant={state.variant}>{state.label}</Badge>
        </CardTitle>
        <div className="flex flex-wrap gap-2">
          {canPay && (
            <Link href={`/payments/new?customer=${customerId}&${kind}=${id}`} className={buttonVariants({ size: "sm" })}>
              <Plus /> Record payment
            </Link>
          )}
          {returnable && can(user.role, "refunds.manage") && (
            <Link href={`/refunds/new?${kind}=${id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Undo2 /> Return / refund
            </Link>
          )}
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          {[
            ["Value", data.amount - data.returned],
            ["Paid", data.paid],
            ["Awaiting verification", data.pending],
            ["Still due", Math.max(0, data.due)],
          ].map(([label, value]) => (
            <div key={label as string} className="surface-muted grid rounded-lg px-3 py-2">
              <dt className="text-[11px] text-subtle">{label}</dt>
              <dd className={cn("font-semibold tabular-nums", label === "Still due" && (value as number) > 0.005 && "text-destructive")}>{formatMoney(value as number)}</dd>
            </div>
          ))}
        </dl>
        {data.returned > 0 && <p className="-mt-2 text-xs text-subtle">{formatMoney(data.returned)} of goods were returned.</p>}
        {(data.allocations.length > 0 || data.refunds.length > 0) && (
          <ul className="grid gap-1.5 text-sm">
            {data.allocations.length > 0 && <li className="text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase">Payments made ({data.allocations.length})</li>}
            {data.allocations.map((a, i) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="mr-1 text-subtle tabular-nums">{i + 1}.</span>
                  <Link href={`/payments/${a.paymentId}`} className="font-mono font-semibold text-primary hover:underline">
                    {a.number}
                  </Link>{" "}
                  · {PAYMENT_METHODS[a.method].label} · {formatDate(a.receivedAt)} · {a.collectedByName}{" "}
                  {a.status !== "confirmed" && <Badge variant={PAYMENT_STATUS[a.status].variant}>{PAYMENT_STATUS[a.status].label}</Badge>}
                </span>
                <span className="grid text-right leading-tight">
                  <span className={cn("tabular-nums", (a.status === "rejected" || a.status === "voided") && "text-subtle line-through")}>{formatMoney(a.amount)}</span>
                  {showLeft && a.status !== "rejected" && a.status !== "voided" && (
                    <span className="text-[11px] text-subtle tabular-nums">{(leftAfter.get(a.id) ?? 0) > 0.005 ? `${formatMoney(leftAfter.get(a.id))} left` : "nothing left"}</span>
                  )}
                </span>
              </li>
            ))}
            {data.refunds.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-subtle">
                <span>
                  <span className="font-mono">{r.number}</span> · {formatDate(r.createdAt)} · {r.returnedValue > 0 ? `goods back ${formatMoney(r.returnedValue)}` : ""} {r.reason}
                </span>
                {r.refundAmount > 0 && <span className="text-destructive tabular-nums">−{formatMoney(r.refundAmount)} paid back</span>}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
    <InstallmentPlanCard kind={kind} id={id} number={number} customerId={customerId} due={data.due} pending={data.pending} user={user} />
    </>
  );
}
