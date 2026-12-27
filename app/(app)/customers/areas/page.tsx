import { Suspense } from "react";
import type { Metadata } from "next";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/ui/page-header";
import { TableSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { listAreas } from "@/lib/data/customers";
import { AreaManager } from "./area-manager";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "Areas" };

export default function AreasPage() {
  return (
    <div className="grid gap-6">
      <BackLink href="/customers" />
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
