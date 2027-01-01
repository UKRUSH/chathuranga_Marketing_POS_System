import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getSale, getSaleByToken } from "@/lib/data/pos";
import { ReceiptView } from "./receipt-view";

export const metadata: Metadata = { title: "Receipt" };

type Props = PageProps<"/pos/receipt/[id]">;

export default function ReceiptPage({ params }: Props) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4">
      <Suspense fallback={<Skeleton className="h-[32rem] rounded-xl" />}>
        <ReceiptScreen params={params} />
      </Suspense>
    </div>
  );
}

async function ReceiptScreen({ params }: Pick<Props, "params">) {
  const user = await requireUser();
  if (!can(user.role, "pos.use") && !can(user.role, "sales.view") && !can(user.role, "counter.sell")) return <AccessDenied />;
  const { id } = await params;
  const sale = await getSale(id, user);
  if (!sale) notFound();
  const data = await getSaleByToken(sale.sale.publicToken);
  if (!data) notFound();
  return (
    <>
      {data.status === "voided" ? (
        <Alert variant="error" title="This sale was voided">{sale.sale.voidReason}</Alert>
      ) : (
        <Alert variant="success" title={`${data.number} complete`}>Print the receipt or share the link with the customer.</Alert>
      )}
      <ReceiptView data={data} token={sale.sale.publicToken} saleId={sale.sale.id} />
    </>
  );
}
