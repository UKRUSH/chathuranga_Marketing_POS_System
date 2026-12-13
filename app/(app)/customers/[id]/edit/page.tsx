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
import { areaOptions, getCustomer } from "@/lib/data/customers";
import { moneyInput } from "@/lib/format";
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
  const { allowed } = await authorize("customers.manage");
  if (!allowed) return <AccessDenied />;
  const { id } = await params;
  const data = await getCustomer(id);
  if (!data) notFound();
  const c = data.customer;
  const areas = await areaOptions(c.areaId);
  return (
    <>
      <PageHeader title={`Edit ${c.businessName ?? c.name}`} description={`Customer code ${c.code}`} />
      <CustomerForm
        action={updateCustomer.bind(null, c.id)}
        areas={areas}
        submitLabel="Save changes"
        cancelHref={`/customers/${c.id}`}
        defaults={{
          name: c.name,
          businessName: c.businessName ?? "",
          phone: c.phone,
          phone2: c.phone2 ?? "",
          address: c.address ?? "",
          areaId: c.areaId ?? "",
          type: c.type,
          creditLimit: moneyInput(c.creditLimit),
          notes: c.notes ?? "",
        }}
      />
    </>
  );
}
