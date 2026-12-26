import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { areaOptions, customerPick } from "@/lib/data/customers";
import { firstParam } from "@/lib/data/search";
import { addDaysIso, todayIso } from "@/lib/format";
import { orderPackageOptions } from "@/lib/inventory-packages";
import { saveOrder } from "../actions";
import { OrderForm } from "../order-form";

export const metadata: Metadata = { title: "New order" };

export default function NewOrderPage({ searchParams }: PageProps<"/orders/new">) {
  return (
    <div className="grid gap-6">
      <Link href="/orders" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Orders
      </Link>
      <PageHeader title="New phone order" description="Find the caller, add a package, then confirm. Confirming reserves what is in stock — anything missing waits and is filled when stock arrives." />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <NewOrder searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewOrder({ searchParams }: Pick<PageProps<"/orders/new">, "searchParams">) {
  const { user, allowed } = await authorize("orders.create");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const [areas, customer, packages] = await Promise.all([areaOptions(), customerPick(firstParam(sp.customer)), orderPackageOptions()]);
  const today = todayIso();
  const usable = customer?.isActive ? customer : null;
  return (
    <OrderForm
      action={saveOrder.bind(null, null)}
      areas={areas}
      packages={packages}
      minDate={today}
      canCreateCustomer={can(user.role, "customers.manage")}
      cancelHref="/orders"
      initial={{
        customer: usable,
        deliveryDate: addDaysIso(today, 1),
        deliveryAddress: usable?.address ?? "",
        areaId: usable?.areaId ?? "",
        contactPhone: usable?.phone ?? "",
        notes: "",
        orderDiscount: "",
        lines: [],
      }}
    />
  );
}
