import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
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
          <div className="mb-5 flex items-start justify-between border-b-2 border-black pb-3">
            <div>
              <p className="text-[14pt] font-bold">Chathuranga Marketing Service</p>
              <p>Statement of account</p>
            </div>
            <div className="text-right">
              <p className="font-bold">{name}</p>
              <p>
                {c.code} · {formatPhone(c.phone)}
              </p>
              <p>
                {formatDate(from)} – {formatDate(to)}
              </p>
            </div>
          </div>
          {table(true)}
          {st.pending.length > 0 && <p className="mt-3 text-[9pt]">Awaiting verification (not included): {st.pending.map((p) => `${p.number} ${formatMoney(p.amount)}`).join(", ")}</p>}
          <p className="mt-8 text-center text-[9pt]">Please contact us if anything on this statement is not as you expect.</p>
        </PrintPage>
      </PrintPortal>
    </>
  );
}
