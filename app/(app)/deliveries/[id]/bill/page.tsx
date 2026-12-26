import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getDeliveryBill } from "@/lib/data/delivery-bill";
import { BillView } from "./bill-view";

export const metadata: Metadata = { title: "Delivery bill" };

type Props = { params: Promise<{ id: string }> };

export default function DeliveryBillPage({ params }: Props) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Bill params={params} />
      </Suspense>
    </div>
  );
}

async function Bill({ params }: Pick<Props, "params">) {
  const user = await requireUser();
  if (!can(user.role, "delivery.view") && !can(user.role, "delivery.update")) return <AccessDenied />;
  const { id } = await params;
  const data = await getDeliveryBill(id, user);
  if (!data) notFound();
  return (
    <>
      <Link href={`/deliveries/${id}`} className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> {data.number}
      </Link>
      <PageHeader title={`Bill — ${data.number}`} description={data.ready ? `${data.customer.name} · order ${data.orderNumber}` : undefined} />
      {data.ready ? <BillView data={data} deliveryId={id} /> : <Alert variant="info">Record the delivery first — the bill is ready once the goods are handed over.</Alert>}
    </>
  );
}
