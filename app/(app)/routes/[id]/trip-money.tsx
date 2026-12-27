import Link from "next/link";
import { Trash2, Wallet } from "lucide-react";
import { ActionButton } from "@/components/action-button";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { canRecordTripExpenses, tripExpenses, tripMoney } from "@/lib/data/trips";
import { formatDate, formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";
import { deleteTripExpense } from "../../vehicles/[id]/daily-report/actions";
import { TripExpenseForm } from "../../vehicles/[id]/daily-report/expense-form";

const LABEL = { food: "Food", fuel: "Fuel", other: "Other" } as const;

/** The day's income and expenses for the vehicle, with the crew leader adding expenses. */
export async function TripMoneyCard({ vehicleId, plate, date, user }: { vehicleId: string; plate: string; date: string; user: CurrentUser }) {
  const today = todayIso();
  const [money, expenses, mayAdd] = await Promise.all([tripMoney(vehicleId, date), tripExpenses(vehicleId, date), canRecordTripExpenses(user, vehicleId, date, today)]);
  if (!money) return null;
  const office = can(user.role, "delivery.manage");
  const tiles = [
    { label: `Delivered (${money.deliveries})`, value: money.delivered },
    { label: "POS sales", value: money.pos },
    { label: "Income", value: money.income, strong: true },
    { label: "Expenses", value: money.expenses, tone: money.expenses > 0 ? "text-destructive" : "" },
    { label: "Income − expenses", value: money.net, strong: true, tone: money.net < 0 ? "text-destructive" : "text-success" },
  ];
  return (
    <Card id="trip-money" className="animate-in overflow-hidden">
      <CardHeader className="pb-3 sm:pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2"><Wallet className="size-4 text-primary" aria-hidden /> Daily trip · <span className="font-mono">{plate}</span></CardTitle>
          <Link href={`/vehicles/${vehicleId}/daily-report?date=${date}`} className={buttonVariants({ variant: "outline", size: "sm" })}>Full daily trip report</Link>
        </div>
        <CardDescription>Income and expenses of {plate} on {formatDate(date)} (all its routes that day).</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {tiles.map((x) => (
            <span key={x.label} className="surface-muted grid rounded-lg px-3 py-2">
              <span className="text-[11px] text-subtle">{x.label}</span>
              <span className={cn("tabular-nums", x.strong ? "text-lg font-extrabold" : "font-bold", x.tone)}>{formatMoney(x.value)}</span>
            </span>
          ))}
        </div>
        <p className="text-sm">
          Money collected <strong className="tabular-nums">{formatMoney(money.collected)}</strong>
          {money.pending > 0 && <span className="text-subtle"> (incl. {formatMoney(money.pending)} to verify)</span>}
          {" "}· after expenses <strong className={cn("tabular-nums", money.cashLeft < 0 && "text-destructive")}>{formatMoney(money.cashLeft)}</strong>
        </p>
        <div className="grid gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-subtle uppercase">Expenses</h3>
          {expenses.length ? (
            <ul className="divide-y divide-border rounded-lg border border-border text-sm">
              {expenses.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span><strong>{LABEL[x.category]}</strong>{x.description ? ` · ${x.description}` : ""}<span className="block text-xs text-subtle">{x.createdByName} · {formatDateTime(x.createdAt)}</span></span>
                  <span className="flex items-center gap-1">
                    <strong className="tabular-nums">{formatMoney(x.amount)}</strong>
                    {(office || (mayAdd && x.createdById === user.id)) && (
                      <ActionButton variant="ghost" size="icon-sm" className="text-destructive" action={deleteTripExpense.bind(null, x.id)}
                        confirm={{ title: `Remove this ${LABEL[x.category].toLowerCase()} expense?`, description: `${formatMoney(x.amount)} comes off the day's expenses.`, confirmLabel: "Remove", destructive: true }}>
                        <Trash2 /><span className="sr-only">Remove</span>
                      </ActionButton>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-subtle">No expenses yet.</p>}
          {mayAdd ? <TripExpenseForm vehicleId={vehicleId} date={date} />
            : date > today ? <p className="text-xs text-subtle">Expenses can be added on the day.</p>
            : <p className="text-xs text-subtle">The day&apos;s team leader adds expenses (today or yesterday); the office any day.</p>}
        </div>
      </CardContent>
    </Card>
  );
}
