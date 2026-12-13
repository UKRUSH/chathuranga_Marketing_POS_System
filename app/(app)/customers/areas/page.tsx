import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { TableSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { listAreas } from "@/lib/data/customers";
import { AreaManager } from "./area-manager";

export const metadata: Metadata = { title: "Areas" };

export default function AreasPage() {
  return (
    <div className="grid gap-6">
      <Link href="/customers" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Customers
      </Link>
      <PageHeader title="Delivery areas" description="Towns or routes. Each customer and order belongs to one, which makes planning deliveries by area easy." />
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <Areas />
      </Suspense>
    </div>
  );
}

async function Areas() {
  const { user, allowed } = await authorize("customers.view");
  if (!allowed) return <AccessDenied />;
  return <AreaManager areas={await listAreas()} canManage={can(user.role, "customers.manage")} />;
}
