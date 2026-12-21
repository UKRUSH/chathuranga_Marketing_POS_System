import Link from "next/link";
import { CalendarClock, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { documentPlans, type PlanWithProgress } from "@/lib/data/installments";
import { formatDate, formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { INSTALLMENT_FREQUENCIES, INSTALLMENT_ITEM_STATE, PLAN_STATE, type PlanProgress } from "@/lib/installment-labels";
import { cn } from "@/lib/utils";
import { CancelPlanButton, SetupPlanButton } from "@/app/(app)/payments/installments/plan-controls";

/**
 * The installment plan of an invoice / delivered order: schedule, what is paid, what is left and
 * what is overdue. With no plan, the office can set one up while something is still due.
 */
export async function InstallmentPlanCard({
  kind,
  id,
  number,
  customerId,
  due,
  pending,
  user,
}: {
  kind: "sale" | "order";
  id: string;
  number: string;
  customerId: string | null;
  due: number;
  pending: number;
  user: CurrentUser;
}) {
  if (!customerId) return null;
  const today = todayIso();
  const { current, history } = await documentPlans(kind, id, today);
  const manage = can(user.role, "payments.manage");
  const canPay = can(user.role, "payments.manage") || can(user.role, "payments.collect");

  if (!current) {
    if (!manage || due <= 0.005) return history.length ? <PastPlans plans={history} /> : null;
    return (
      <Card className="animate-in" id="installments">
        <CardHeader className="flex-row items-center justify-between gap-3">
          <div className="grid gap-1">
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="size-4 text-primary" aria-hidden /> Installments
            </CardTitle>
            <CardDescription>The customer can pay the {formatMoney(due)} still due in parts, on agreed dates.</CardDescription>
          </div>
          <SetupPlanButton kind={kind} id={id} number={number} due={due} pending={pending} today={today} />
        </CardHeader>
        {history.length > 0 && (
          <CardContent>
            <PastPlansList plans={history} />
          </CardContent>
        )}
      </Card>
    );
  }

  const { plan, progress: pr } = current;
  const state = PLAN_STATE[pr.state];
  const payHref = `/payments/new?customer=${customerId}&${kind}=${id}&amount=${pr.dueNow.toFixed(2)}`;
  return (
    <Card className="animate-in overflow-hidden" id="installments">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle className="flex flex-wrap items-center gap-2">
            <CalendarClock className="size-4 text-primary" aria-hidden /> Installment plan <span className="font-mono text-sm">{plan.number}</span> <Badge variant={state.variant}>{state.label}</Badge>
          </CardTitle>
          <CardDescription>
            {formatMoney(plan.planAmount)} in {pr.count} installments, {INSTALLMENT_FREQUENCIES[plan.frequency].every} · set up by {plan.createdByName} on {formatDate(plan.createdAt)}
            {plan.notes ? ` · ${plan.notes}` : ""}
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          {canPay && pr.state !== "completed" && (
            <Link href={payHref} className={buttonVariants({ size: "sm" })}>
              <Plus /> Pay installment
            </Link>
          )}
          {manage && pr.state !== "completed" && <CancelPlanButton id={plan.id} number={plan.number} />}
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Summary pr={pr} total={plan.planAmount} />
        <Schedule pr={pr} />
        {history.length > 0 && <PastPlansList plans={history} />}
      </CardContent>
    </Card>
  );
}

function Summary({ pr, total }: { pr: PlanProgress; total: number }) {
  const percent = total > 0 ? Math.min(100, Math.round((pr.paidOff / total) * 100)) : 0;
  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <Tile label="Paid" value={formatMoney(pr.paidOff)} hint={`${pr.paidCount} of ${pr.count} installments`} />
        <Tile label="Still to pay" value={formatMoney(pr.remaining)} strong={pr.remaining > 0.005} />
        <Tile
          label={pr.overdueCount ? "Overdue" : "Next installment"}
          value={pr.overdueCount ? formatMoney(pr.overdueAmount) : pr.next ? formatMoney(pr.next.left) : "—"}
          hint={pr.overdueCount ? `${pr.overdueCount} installment${pr.overdueCount === 1 ? "" : "s"} late` : pr.next ? `due ${formatDate(pr.next.dueDate)}` : "All paid"}
          danger={pr.overdueCount > 0}
        />
        <Tile label="Awaiting verification" value={pr.awaiting > 0.005 ? formatMoney(pr.awaiting) : "—"} hint={pr.awaiting > 0.005 ? "counts once confirmed" : undefined} />
      </dl>
      <div className="grid gap-1">
        <div className="h-2 overflow-hidden rounded-full bg-foreground/8" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Plan paid">
          <div className={cn("h-full rounded-full", pr.state === "overdue" ? "bg-destructive" : "bg-primary")} style={{ width: `${percent}%` }} />
        </div>
        <span className="text-right text-[11px] text-subtle">{percent}% paid</span>
      </div>
    </div>
  );
}

function Tile({ label, value, hint, strong, danger }: { label: string; value: string; hint?: string; strong?: boolean; danger?: boolean }) {
  return (
    <div className="surface-muted grid rounded-lg px-3 py-2">
      <dt className="text-[11px] text-subtle">{label}</dt>
      <dd className={cn("font-semibold tabular-nums", strong && "font-bold", danger && "text-destructive")}>{value}</dd>
      {hint && <dd className="text-[11px] text-subtle">{hint}</dd>}
    </div>
  );
}

function Schedule({ pr }: { pr: PlanProgress }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-sm">
        <thead className="bg-canvas/70 text-left text-[11px] tracking-[0.06em] text-subtle uppercase">
          <tr>
            <th className="px-3 py-2">#</th>
            <th className="px-3 py-2">Due</th>
            <th className="px-3 py-2 text-right">Amount</th>
            <th className="px-3 py-2 text-right">Paid</th>
            <th className="px-3 py-2 text-right">Left</th>
            <th className="px-3 py-2 text-right">Status</th>
          </tr>
        </thead>
        <tbody>
          {pr.items.map((i) => {
            const st = INSTALLMENT_ITEM_STATE[i.state];
            return (
              <tr key={i.seq} className={cn("border-t border-border", i.state === "overdue" && "bg-destructive/5")}>
                <td className="px-3 py-2 font-semibold text-subtle tabular-nums">{i.seq}</td>
                <td className="px-3 py-2 whitespace-nowrap">{formatDate(i.dueDate)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatMoney(i.amount)}</td>
                <td className="px-3 py-2 text-right text-subtle tabular-nums">{i.paid > 0 ? formatMoney(i.paid) : "—"}</td>
                <td className={cn("px-3 py-2 text-right font-semibold tabular-nums", i.left <= 0.005 && "font-normal text-subtle")}>{i.left > 0.005 ? formatMoney(i.left) : "—"}</td>
                <td className="px-3 py-2 text-right">
                  <Badge variant={st.variant}>{st.label}</Badge>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PastPlansList({ plans }: { plans: PlanWithProgress[] }) {
  return (
    <ul className="grid gap-1 text-xs text-subtle">
      {plans.map(({ plan, progress }) => (
        <li key={plan.id}>
          <span className="font-mono">{plan.number}</span> · {formatMoney(plan.planAmount)} in {progress.count} installments ·{" "}
          {plan.status === "cancelled" ? `cancelled ${formatDateTime(plan.cancelledAt)} by ${plan.cancelledByName}${plan.cancelReason ? ` — ${plan.cancelReason}` : ""}` : PLAN_STATE[progress.state].label.toLowerCase()}
        </li>
      ))}
    </ul>
  );
}

function PastPlans({ plans }: { plans: PlanWithProgress[] }) {
  return (
    <Card className="animate-in" id="installments">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarClock className="size-4 text-primary" aria-hidden /> Earlier installment plans
        </CardTitle>
      </CardHeader>
      <CardContent>
        <PastPlansList plans={plans} />
      </CardContent>
    </Card>
  );
}
