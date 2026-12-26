import { Suspense } from "react";
import { desc,eq } from "drizzle-orm";
import { PageHeader } from "@/components/ui/page-header";
import { AccessDenied } from "@/components/access-denied";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getDb, schema } from "@/lib/db";
import { packageVersion } from "@/lib/inventory-packages";
import { Packages } from "./packages";

export const metadata = {title:"Packege"};
export default function Page() {
  return <>
    <PageHeader title="Packege" description="Group warehouse products for a customer. Stock is deducted only when you mark the package pending."/>
    <Suspense fallback={<p>Loading packages…</p>}><List/></Suspense>
  </>;
}

async function List() {
  const {user,allowed} = await authorize("inventory.view");
  if (!allowed) return <AccessDenied/>;
  const db = await getDb();
  const {inventoryPackages:p,customers:c} = schema;
  const rows = await db.select({id:p.id,version:packageVersion,customerId:p.customerId,number:p.number,name:p.name,createdAt:p.createdAt,pendingAt:p.pendingAt,
    lines:p.lines,customer:c.name,code:c.code,business:c.businessName}).from(p)
    .innerJoin(c,eq(p.customerId,c.id)).orderBy(desc(p.number));
  return <Packages rows={rows} manage={can(user.role,"inventory.manage")}/>;
}
