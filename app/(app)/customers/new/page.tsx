import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { areaOptions } from "@/lib/data/customers";
import { firstParam } from "@/lib/data/search";
import { createCustomer } from "../actions";
import { CustomerForm } from "../customer-form";
import { EMPTY_CUSTOMER } from "../form-values";

export const metadata: Metadata = { title: "New customer" };

export default function NewCustomerPage({ searchParams }: PageProps<"/customers/new">) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Link href="/customers" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Customers
      </Link>
      <PageHeader title="New customer" description="A customer code is assigned automatically. The mobile number must be unique." />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <NewCustomer searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewCustomer({ searchParams }: Pick<PageProps<"/customers/new">, "searchParams">) {
  const { allowed } = await authorize("customers.manage");
  if (!allowed) return <AccessDenied />;
  const [areas, sp] = await Promise.all([areaOptions(), searchParams]);
  return (
    <CustomerForm
      action={createCustomer}
      areas={areas}
      submitLabel="Save customer"
      cancelHref="/customers"
      defaults={{ ...EMPTY_CUSTOMER, phone: firstParam(sp.phone) }}
    />
  );
}
