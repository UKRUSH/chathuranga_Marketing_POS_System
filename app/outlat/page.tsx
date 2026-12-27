import { Suspense } from "react";
import AppShell from "@/components/layout/app-shell";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { legacyOutletCosts, pendingOutletRequests } from "@/lib/outlets";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { requireUser } from "@/lib/auth/dal";
import { logout } from "@/app/actions/auth";
import { AccessDenied } from "@/components/access-denied";
import { getDb, hasOutletTables } from "@/lib/db";
import { outlets, outletEvents, outletAssets, outletStock, outletAssignments, employees, products, warehouseStock } from "@/lib/db/schema";
import { requestTime } from "@/lib/now";
import { Workspace } from "./workspace";

export const metadata = { title: "Outlat" };
type Props = { searchParams: Promise<{ id?: string }> };

export default function Page(props: Props) {
  return <Suspense fallback={<p className="p-8">Loading Outlat…</p>}><Content {...props} /></Suspense>;
}

async function Content({searchParams}: Props) {
  const user = await requireUser({outlet:true});
  const admin = user.role === "admin" && !user.outletId;
  if (user.outletOnly && !user.outletId) {
    return <main className="mx-auto grid max-w-lg gap-4 p-8">
      <h1 className="text-xl font-bold">Outlet assignment pending</h1>
      <ThemeToggle className="justify-self-start" />
      <p>Ask your administrator to assign your outlet before you start.</p>
      <form action={logout}><button className="font-semibold text-primary">Sign out</button></form>
    </main>;
  }
  if (!admin && !user.outletId) return <AccessDenied />;
  const db = await getDb();
  if (!(await hasOutletTables(db))) return <p className="p-6">Outlat requires database migration 0011. Run npm run db:migrate before using this module.</p>;
  const requested = (await searchParams).id;
  const locations = await db.select({
    id:outlets.id, name:outlets.name,address:outlets.address,
    income:sql<number>`coalesce(sum(${outletEvents.total}),0)`.mapWith(Number),
    bills:sql<number>`count(${outletEvents.id})`.mapWith(Number),
  }).from(outlets).leftJoin(outletEvents,and(eq(outlets.id,outletEvents.outletId),eq(outletEvents.kind,"sale")))
    .where(user.outletId ? eq(outlets.id,user.outletId) : undefined).groupBy(outlets.id).orderBy(asc(outlets.name));
  const current = locations.find(o=>o.id===requested) ?? locations[0];
  const fields = {id:products.id,name:products.name,sku:products.sku,barcode:products.barcode,unit:products.unit,price:products.sellingPrice,minimum:products.minSellingPrice,reorder:products.reorderLevel,active:products.isActive};

  const [stock,warehouse,assets,history,staff,requests] = current ? await Promise.all([
    db.select({...fields,balance:outletStock.balance}).from(outletStock).innerJoin(products,eq(products.id,outletStock.productId))
      .where(eq(outletStock.outletId,current.id)).orderBy(products.name),
    admin ? db.select({...fields,balance:sql<number>`${warehouseStock.onHand} - ${warehouseStock.reserved}`.mapWith(Number)})
      .from(warehouseStock).innerJoin(products,eq(products.id,warehouseStock.productId)).where(eq(products.isActive,true)).orderBy(products.name) : [],
    db.select().from(outletAssets).where(eq(outletAssets.outletId,current.id)).orderBy(outletAssets.name),
    db.select().from(outletEvents).where(eq(outletEvents.outletId,current.id)).orderBy(desc(outletEvents.number)),
    admin ? db.select({name:employees.fullName,id:employees.id}).from(employees)
      .innerJoin(outletAssignments,eq(employees.id,outletAssignments.employeeId)).where(eq(outletAssignments.outletId,current.id)) : [],
    pendingOutletRequests(db,user),
  ]) : [[],[],[],[],[],[]];
  const legacyCosts = admin ? await legacyOutletCosts(db,history) : {};
  if (!admin) {
    // Only public receipt fields may cross the server boundary for outlet staff.
    for (const event of history) {
      event.lines = event.lines.map(({id,name,qty,price,unit})=>({id,name,qty,price,unit}));
    }
  }
  const workspace = <Workspace now={requestTime()} key={current?.id ?? "new"} {...{admin,locations,current,stock,warehouse,assets,history,staff,requests,legacyCosts}} />;
  if (admin) {
    return (
      <AppShell>
        <div className="grid min-w-0 grid-cols-1 gap-5">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-2xl font-bold">Outlat</h1>
            <ThemeToggle className="lg:hidden" />
          </div>
          {workspace}
        </div>
      </AppShell>
    );
  }

  return <main className="mx-auto grid max-w-7xl grid-cols-1 gap-5 p-4 sm:p-8">
    <header className="flex flex-wrap items-center gap-3 border-b border-border pb-4">
      <h1 className="mr-auto text-xl font-bold sm:text-2xl">Outlat dashboard</h1>
      <ThemeToggle />
      <span className="text-sm text-subtle">{user.fullName}</span>
      <form action={logout}><button className="font-semibold text-primary">Sign out</button></form>
    </header>
    {workspace}
  </main>;
}
