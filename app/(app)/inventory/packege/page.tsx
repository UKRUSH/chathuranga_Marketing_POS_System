import { Suspense } from "react";
import { desc } from "drizzle-orm";
import { PageHeader } from "@/components/ui/page-header";
import { AccessDenied } from "@/components/access-denied";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getDb, schema } from "@/lib/db";
import { packageLocked, packageVersion } from "@/lib/inventory-packages";
import { Packages } from "./packages";

export const metadata = {title:"Packege"};
export default function Page() {
  return <>
    <PageHeader title="Packege" description="Save a reusable product list with quantities. Inventory stays unchanged."/>
    <Suspense fallback={<p>Loading packages…</p>}><List/></Suspense>
  </>;
}

async function List() {
  const {user,allowed} = await authorize("inventory.view");
  if (!allowed) return <AccessDenied/>;
  const db = await getDb();
  const p = schema.inventoryPackages;
  const rows = await db.select({id:p.id,version:packageVersion,number:p.number,name:p.name,
    createdAt:p.createdAt,lines:p.lines,locked:packageLocked}).from(p).orderBy(desc(p.number));
  return <Packages rows={rows} manage={can(user.role,"inventory.manage")}/>;
}
