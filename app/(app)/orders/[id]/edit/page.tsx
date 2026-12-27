import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { areaOptions } from "@/lib/data/customers";
import { getOrder } from "@/lib/data/orders";
import { todayIso } from "@/lib/format";
import { EDITABLE_STATUSES } from "@/lib/order-labels";
import { roundQty } from "@/lib/products";
import { saveOrder } from "../../actions";
import { OrderForm } from "../../order-form";

export const metadata: Metadata = { title: "Edit order" };

type Props = PageProps<"/orders/[id]/edit">;

export default function EditOrderPage({ params }: Props) {
  return (
    <div className="grid gap-6">
      <Link href="/orders" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Orders
      </Link>
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <EditOrder params={params} />
      </Suspense>
    </div>
  );
}

async function EditOrder({ params }: Pick<Props, "params">) {
  const { user, allowed } = await authorize("orders.manage");
  if (!allowed) return <AccessDenied />;
  const { id } = await params;
  const data = await getOrder(id, user);
  if (!data) notFound();
  const { order: o, customer: c, areaName, items } = data;
  if (data.monthlyChild || !EDITABLE_STATUSES.includes(o.status)) redirect(`/orders/${o.id}`);
  const areas = await areaOptions(o.areaId);
  const confirmed = o.status === "confirmed";

  return (
    <>
      <PageHeader title={`Edit ${o.number}`} description={confirmed ? "This order is confirmed: saving releases its reservation and reserves the new quantities." : "Draft — stock isn't reserved until you confirm."} />
      <OrderForm
        action={saveOrder.bind(null, o.id)}
        areas={areas}
        minDate={todayIso()}
        canCreateCustomer={false}
        isEdit
        isConfirmed={confirmed}
        cancelHref={`/orders/${o.id}`}
        initial={{
          peopleCount: o.peopleCount,
          customer: {
            id: c.id,
            code: c.code,
            name: c.name,
            businessName: c.businessName,
            phone: c.phone,
            address: c.address,
            areaId: c.areaId,
            areaName,
            type: c.type,
            isActive: c.isActive,
          },
          deliveryDate: o.deliveryDate,
          deliveryAddress: o.deliveryAddress,
          areaId: o.areaId ?? "",
          contactPhone: o.contactPhone,
          notes: o.notes ?? "",
          orderDiscount: o.orderDiscount ? (o.orderDiscount/o.peopleCount).toFixed(2) : "",
          lines: items.map(({ item, sellingPrice, minSellingPrice, barcode, onHand, reserved }) => ({
            product: {
              id: item.productId,
              name: item.productName,
              sku: item.sku,
              barcode,
              unit: item.unit,
              sellingPrice,
              minSellingPrice,
              // A confirmed order's own reservation counts as available to it.
              available: roundQty(onHand - reserved + (confirmed ? item.quantity : 0)),
            },
            quantity: String(item.quantity),
            unitPrice: (item.unitPrice/o.peopleCount).toFixed(2),
            discount: item.discount ? (item.discount/o.peopleCount).toFixed(2) : "",
          })),
        }}
      />
    </>
  );
}
