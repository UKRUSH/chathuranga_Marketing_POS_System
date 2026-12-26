import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { areaOptions, getCustomer } from "@/lib/data/customers";
import { routeOptions } from "@/lib/data/routes";
import { describeVisit } from "@/lib/route-labels";
import { moneyInput, todayIso } from "@/lib/format";
import { updateCustomer } from "../../actions";
import { CustomerForm } from "../../customer-form";

export const metadata: Metadata = { title: "Edit customer" };

type Props = PageProps<"/customers/[id]/edit">;

export default function EditCustomerPage({ params }: Props) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Link href="/customers" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Customers
      </Link>
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <EditCustomer params={params} />
      </Suspense>
    </div>
  );
}

async function EditCustomer({ params }: Pick<Props, "params">) {
  const { user, allowed } = await authorize("customers.manage");
  if (!allowed) return <AccessDenied />;
  const { id } = await params;
  const data = await getCustomer(id);
  if (!data) notFound();
  const c = data.customer;
  const [areas, routes] = await Promise.all([areaOptions(c.areaId), can(user.role, "routes.manage") ? routeOptions(todayIso()) : Promise.resolve(null)]);
  return (
    <>
      <PageHeader title={`Edit ${c.businessName ?? c.name}`} description={`Customer code ${c.code}`} />
      <CustomerForm
        action={updateCustomer.bind(null, c.id)}
        areas={areas}
        routes={routes?.map((r) => ({ id: r.id, label: r.label, hint: r.nextVisit ? `next visit ${describeVisit(r.nextVisit, todayIso())}` : undefined }))}
        submitLabel="Save changes"
        cancelHref={`/customers/${c.id}`}
        defaults={{
          name: c.name,
          businessName: c.businessName ?? "",
          phone: c.phone,
          phone2: c.phone2 ?? "",
          nic: c.nic ?? "",
          address: c.address ?? "",
          areaName: areas.find((a) => a.id === c.areaId)?.label ?? "",
          routeId: c.routeId ?? "",
          type: c.type,
          creditLimit: moneyInput(c.creditLimit),
          notes: c.notes ?? "",
        }}
      />
    </>
  );
}
