import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { customerPick } from "@/lib/data/customers";
import { firstParam } from "@/lib/data/search";
import { PaymentForm } from "./payment-form";

export const metadata: Metadata = { title: "Record payment" };

type Props = PageProps<"/payments/new">;

export default function NewPaymentPage({ searchParams }: Props) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Link href="/payments" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Payments
      </Link>
      <PageHeader title="Record a payment" description="Money a customer paid against their invoices and delivered orders — or in advance." />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <NewPayment searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewPayment({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  const office = can(user.role, "payments.manage");
  if (!office && !can(user.role, "payments.collect")) return <AccessDenied />;
  const sp = await searchParams;
  const customer = await customerPick(firstParam(sp.customer));
  const sale = firstParam(sp.sale);
  const order = firstParam(sp.order);
  const preselect = sale ? `sale:${sale}` : order ? `order:${order}` : null;
  // "Pay installment" passes what is due now on the plan.
  const amount = firstParam(sp.amount);
  return <PaymentForm initialCustomer={customer} preselect={preselect} office={office} initialAmount={/^\d{1,8}(\.\d{1,2})?$/.test(amount) && Number(amount) > 0 ? amount : ""} />;
}
