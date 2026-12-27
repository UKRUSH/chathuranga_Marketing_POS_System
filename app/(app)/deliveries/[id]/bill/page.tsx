import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getDeliveryBill } from "@/lib/data/delivery-bill";
import { BillView } from "./bill-view";
import { BackLink } from "@/components/back-link";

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
      <BackLink href={`/deliveries/${id}`} />
      <PageHeader title={`Bill — ${data.number}`} description={data.ready ? `${data.customer.name} · order ${data.orderNumber}` : undefined} />
      {data.ready ? <BillView data={data} deliveryId={id} /> : <Alert variant="info">Record the delivery first — the bill is ready once the goods are handed over.</Alert>}
    </>
  );
}
