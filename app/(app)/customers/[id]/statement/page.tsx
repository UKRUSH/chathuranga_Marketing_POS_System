import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { DocAmountWords, DocFooter, DocHeader, DocNote, DocPanels, DocTotals } from "@/components/print-document";
import { PrintButton, PrintPage, PrintPortal } from "@/components/print-portal";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getCustomer } from "@/lib/data/customers";
import { customerStatement } from "@/lib/data/payments";
import { firstParam } from "@/lib/data/search";
import { addDaysIso, formatDate, formatMoney, todayIso } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { TableLabels } from "@/components/ui/table-labels";

export const metadata: Metadata = { title: "Customer statement" };

type Props = PageProps<"/customers/[id]/statement">;

export default function StatementPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <Statement params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const money = (n: number) => (n ? formatMoney(n) : "");
const balanceText = (n: number) => (n < 0 ? `${formatMoney(-n)} CR` : formatMoney(n));

function SummaryLine({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <span className={cn("flex justify-between gap-4 tabular-nums", strong && "border-t border-black pt-0.5 font-bold")}>
      <span>{label}</span>
      <span>{value}</span>
    </span>
  );
}

async function Statement({ params, searchParams }: Props) {
  const user = await requireUser();
  if (!can(user.role, "payments.view") && !can(user.role, "payments.collect")) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const data = await getCustomer(id);
  if (!data) notFound();
  const c = data.customer;
  const today = todayIso();
  const dateOk = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const to = dateOk(firstParam(sp.to)) ? firstParam(sp.to) : today;
  const from = dateOk(firstParam(sp.from)) && firstParam(sp.from) <= to ? firstParam(sp.from) : addDaysIso(to, -89);
  const st = await customerStatement(c.id, from, to);
  const name = c.businessName ?? c.name;
  const charged = Math.round(st.lines.reduce((sum, l) => sum + l.debit, 0) * 100) / 100;
  const credited = Math.round(st.lines.reduce((sum, l) => sum + l.credit, 0) * 100) / 100;

  const table = (print: boolean) => (
    <table className={cn("w-full border-collapse", print ? "text-[9pt]" : "text-sm")}>
      <thead>
        <tr className={print ? "border-y border-black text-left" : "border-b border-border text-left text-[11px] tracking-[0.06em] text-subtle uppercase"}>
          <th className={print ? "py-1.5" : "h-10 px-4 first:pl-6"}>Date</th>
          <th className={print ? "" : "px-4"}>Reference</th>
          <th className={print ? "" : "px-4"}>Details</th>
          <th className={cn("text-right", !print && "px-4")}>Charged</th>
          <th className={cn("text-right", !print && "px-4")}>Paid / credited</th>
          <th className={cn("text-right", !print && "px-4 last:pr-6")}>Balance</th>
        </tr>
      </thead>
      <tbody>
        <tr className={print ? "border-b border-black/20" : "border-b border-border bg-canvas/50"}>
          <td className={print ? "py-1" : "px-4 py-2.5 first:pl-6"}>{formatDate(from)}</td>
          <td className={print ? "" : "px-4"} />
          <td className={cn("font-semibold", !print && "px-4")}>Opening balance</td>
          <td />
          <td />
          <td className={cn("text-right font-semibold tabular-nums", !print && "px-4 last:pr-6")}>{balanceText(st.opening)}</td>
        </tr>
        {st.lines.map((l, i) => (
          <tr key={`${l.reference}-${l.kind}-${i}`} className={print ? "border-b border-black/20" : "border-b border-border"}>
            <td className={cn("whitespace-nowrap", print ? "py-1" : "px-4 py-2.5 first:pl-6")}>{formatDate(l.date)}</td>
            <td className={cn("font-mono", !print && "px-4")}>
              {!print && l.href ? (
                <Link href={l.href} className="text-primary hover:underline">
                  {l.reference}
                </Link>
              ) : (
                l.reference
              )}
            </td>
            <td className={print ? "" : "px-4"}>{l.description}</td>
            <td className={cn("text-right tabular-nums", !print && "px-4")}>{money(l.debit)}</td>
            <td className={cn("text-right tabular-nums", !print && "px-4")}>{money(l.credit)}</td>
            <td className={cn("text-right tabular-nums", !print && "px-4 last:pr-6")}>{balanceText(l.balance)}</td>
          </tr>
        ))}
        <tr className={print ? "border-t-2 border-black font-bold" : "font-bold"}>
          <td className={print ? "py-1.5" : "px-4 py-3 first:pl-6"} colSpan={5}>
            Balance on {formatDate(to)} {st.closing < 0 ? "(in credit)" : st.closing > 0 ? "(owed by the customer)" : ""}
          </td>
          <td className={cn("text-right tabular-nums", !print && "px-4 last:pr-6")}>{balanceText(st.closing)}</td>
        </tr>
      </tbody>
    </table>
  );

  return (
    <>
      <Link href={`/customers/${c.id}`} className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> {name}
      </Link>
      <PageHeader
        eyebrow="Customer statement"
        title={name}
        description={`${c.code} · ${formatPhone(c.phone)} · ${formatDate(from)} to ${formatDate(to)}`}
        actions={
          <>
            <Form action={`/customers/${c.id}/statement`} className="flex flex-wrap items-end gap-2">
              <div className="grid gap-1">
                <Label htmlFor="sfrom" className="text-xs">
                  From
                </Label>
                <Input id="sfrom" name="from" type="date" defaultValue={from} className="w-40" />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="sto" className="text-xs">
                  To
                </Label>
                <Input id="sto" name="to" type="date" defaultValue={to} max={today} className="w-40" />
              </div>
              <Button type="submit" variant="secondary">
                Show
              </Button>
            </Form>
            <PrintButton label="Print" variant="primary" />
          </>
        }
      />
      <Card className="animate-in overflow-hidden">
        <div className="rt overflow-x-auto" data-mobile="cards">
          {table(false)}
          <TableLabels />
        </div>
      </Card>
      {st.pending.length > 0 && (
        <Card className="animate-in">
          <CardContent className="text-sm">
            <p className="font-semibold">Not yet counted — awaiting verification</p>
            {st.pending.map((p) => (
              <p key={p.id}>
                {formatDate(p.date)} ·{" "}
                <Link href={`/payments/${p.id}`} className="font-mono text-primary hover:underline">
                  {p.number}
                </Link>{" "}
                · {p.method.replace("_", " ")} · {formatMoney(p.amount)}
              </p>
            ))}
          </CardContent>
        </Card>
      )}
      <PrintPortal>
        <PrintPage>
          <DocHeader title="Statement of account" lines={[`${formatDate(from)} – ${formatDate(to)}`]} />
          <DocPanels
            panels={[
              { title: "Customer", lines: [name, c.businessName ? c.name : null, `Customer ${c.code}`, `Tel ${formatPhone(c.phone)}`] },
              {
                title: "Account summary",
                plain: true,
                lines: [
                  <SummaryLine key="o" label="Opening balance" value={balanceText(st.opening)} />,
                  <SummaryLine key="d" label="Charged in period" value={formatMoney(charged)} />,
                  <SummaryLine key="c" label="Paid / credited in period" value={formatMoney(credited)} />,
                  <SummaryLine key="b" label={st.closing < 0 ? "Balance in your favour" : "Balance due"} value={balanceText(st.closing)} strong />,
                ],
              },
            ]}
          />
          <table className="doc-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Reference</th>
                <th>Details</th>
                <th className="num">Charged</th>
                <th className="num">Paid / credited</th>
                <th className="num">Balance</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="whitespace-nowrap">{formatDate(from)}</td>
                <td />
                <td className="font-semibold">Opening balance</td>
                <td />
                <td />
                <td className="num font-semibold">{balanceText(st.opening)}</td>
              </tr>
              {st.lines.map((l, i) => (
                <tr key={`${l.reference}-${l.kind}-${i}`}>
                  <td className="whitespace-nowrap">{formatDate(l.date)}</td>
                  <td className="font-mono">{l.reference}</td>
                  <td>{l.description}</td>
                  <td className="num">{money(l.debit)}</td>
                  <td className="num">{money(l.credit)}</td>
                  <td className="num">{balanceText(l.balance)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>
                  Totals · {st.lines.length} transaction{st.lines.length === 1 ? "" : "s"}
                </td>
                <td className="num">{formatMoney(charged)}</td>
                <td className="num">{formatMoney(credited)}</td>
                <td className="num">{balanceText(st.closing)}</td>
              </tr>
            </tfoot>
          </table>
          <DocTotals rows={[{ label: st.closing < 0 ? "In credit" : "Balance due", value: balanceText(st.closing), tone: "grand" }]}>
            {st.closing > 0.005 && <DocAmountWords amount={st.closing} />}
            <p className="mt-1 text-[8.5pt] text-neutral-600">CR = in credit (we owe the customer).</p>
          </DocTotals>
          {st.pending.length > 0 && (
            <DocNote label="Awaiting verification — not included above">{st.pending.map((p) => `${p.number} · ${p.method.replace("_", " ")} · ${formatMoney(p.amount)}`).join("\n")}</DocNote>
          )}
          <DocFooter message="Please contact us if anything on this statement is not as you expect." />
        </PrintPage>
      </PrintPortal>
    </>
  );
}
