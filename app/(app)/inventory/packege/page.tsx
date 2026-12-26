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
    <PageHeader title="Packege" description="Group warehouse products for one or more customers. Mark each customer pending separately to deduct one set of products."/>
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
  const links = schema.inventoryPackageCustomers;
  const extra = await db.select({packageId:links.packageId,pendingAt:links.pendingAt,id:c.id,name:c.name,code:c.code,business:c.businessName})
    .from(links).innerJoin(c,eq(c.id,links.customerId)).orderBy(c.name);
  const groups = new Map<string,{id:string;label:string;pendingAt:Date|null}[]>();
  for (const customer of extra) {
    const list = groups.get(customer.packageId) ?? [];
    list.push({pendingAt:customer.pendingAt,id:customer.id,label:[customer.code,customer.name,customer.business].filter(Boolean).join(" · ")});
    groups.set(customer.packageId,list);
  }
  return <Packages rows={rows.map(row=>({...row,extra:groups.get(row.id) ?? []}))} manage={can(user.role,"inventory.manage")}/>;
}
