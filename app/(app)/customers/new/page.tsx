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
import { areaOptions, nextCustomerCodePreview } from "@/lib/data/customers";
import { routeOptions } from "@/lib/data/routes";
import { todayIso } from "@/lib/format";
import { describeVisit } from "@/lib/route-labels";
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
      <PageHeader title="New customer" description="The customer ID is suggested automatically. The mobile number must be unique." />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <NewCustomer searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewCustomer({ searchParams }: Pick<PageProps<"/customers/new">, "searchParams">) {
  const { user, allowed } = await authorize("customers.manage");
  if (!allowed) return <AccessDenied />;
  const canRoute = can(user.role, "routes.manage");
  const [areas, routes, suggestedCode, sp] = await Promise.all([areaOptions(), canRoute ? routeOptions(todayIso()) : Promise.resolve(null), nextCustomerCodePreview(), searchParams]);
  // Opened from a route's page: pre-select it and go back there after saving.
  const fromRoute = routes?.find((r) => r.id === firstParam(sp.route));
  return (
    <CustomerForm
      action={createCustomer}
      areas={areas}
      routes={routes?.map((r) => ({ id: r.id, label: r.label, hint: r.nextVisit ? `next visit ${describeVisit(r.nextVisit, todayIso())}` : undefined }))}
      returnTo={fromRoute ? `/routes/${fromRoute.id}` : undefined}
      suggestedCode={suggestedCode}
      submitLabel="Save customer"
      cancelHref={fromRoute ? `/routes/${fromRoute.id}` : "/customers"}
      defaults={{ ...EMPTY_CUSTOMER, phone: firstParam(sp.phone), routeId: fromRoute?.id ?? "" }}
    />
  );
}
