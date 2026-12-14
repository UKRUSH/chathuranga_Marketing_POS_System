import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { documentPayments, getPayment, returnableLines } from "@/lib/data/payments";
import { firstParam } from "@/lib/data/search";
import { formatMoney } from "@/lib/format";
import { RefundForm } from "./refund-form";

export const metadata: Metadata = { title: "Return / refund" };

type Props = PageProps<"/refunds/new">;

export default function NewRefundPage({ searchParams }: Props) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Link href="/refunds" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Returns & refunds
      </Link>
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <NewRefund searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewRefund({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("refunds.manage");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const sale = firstParam(sp.sale);
  const order = firstParam(sp.order);
  const payment = firstParam(sp.payment);

  if (payment) {
    const data = await getPayment(payment, user);
    if (!data) notFound();
    return (
      <>
        <PageHeader title={`Refund ${data.payment.number}'s advance`} description={`${formatMoney(data.unallocated)} of this payment isn't allocated to any invoice or order.`} />
        <RefundForm kind="payment" id={payment} lines={[]} money={{ amount: 0, returned: 0, paid: 0, unallocated: data.unallocated }} backHref={`/payments/${payment}`} />
      </>
    );
  }
  // Opened without an invoice, order or payment: the list explains how to start one.
  if (!sale && !order) redirect("/refunds");
  const kind = sale ? "sale" : "order";
  const id = sale || order;
  const [source, money] = await Promise.all([returnableLines(kind, id), documentPayments(kind, id)]);
  if (!source || !money) notFound();
  const backHref = kind === "sale" ? `/sales/${id}` : `/orders/${id}`;
  return (
    <>
      <PageHeader
        title={`Customer return — ${source.number}`}
        description={`${source.customerName}. Returned goods go back into the warehouse; money can be paid back up to what the customer has then overpaid.`}
      />
      {source.lines.every((l) => l.returnable <= 0) ? (
        <Alert variant="info">Everything on {source.number} has already been returned.</Alert>
      ) : (
        <RefundForm kind={kind} id={id} lines={source.lines} money={{ amount: money.amount, returned: money.returned, paid: money.paid }} backHref={backHref} />
      )}
    </>
  );
}
