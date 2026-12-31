import { Suspense } from "react";
import Link from "next/link";
import { and, desc, eq, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import { MessagesSquare, Search } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { customerSearch } from "@/lib/data/customers";
import { firstParam, likePattern, parsePage } from "@/lib/data/search";
import { getDb } from "@/lib/db";
import { customers as c, inquiries as i, users as u, employees as e, orders as o, routes as r, deliveries as d } from "@/lib/db/schema";
import { alias } from "drizzle-orm/pg-core";
import { formatDate, formatDateTime } from "@/lib/format";
import { DELIVERY_STATUS } from "@/lib/delivery-labels";
import { formatPhone } from "@/lib/phone";
import { NewInquiry, ServiceStepButton, StatusButton } from "./controls";
import { LiveForm } from "@/components/live-form";

const STAGE: Record<string, { label: string; variant: "warning" | "default" | "muted" | "success" }> = {
  deliver_new: { label: "New product on next visit", variant: "warning" },
  return_old: { label: "Old product to return to warehouse", variant: "warning" },
  collect: { label: "Collect on next visit", variant: "warning" },
  repairing: { label: "Repairing at office", variant: "default" },
  return: { label: "Give back on a visit", variant: "warning" },
  done: { label: "Done", variant: "success" },
};

export const metadata = { title: "Inquiries" };
type Props = { searchParams: Promise<Record<string,string|string[]|undefined>> };

export default function Page(props: Props) {
  return <div className="grid gap-5">
    <PageHeader title="Inquiries" description="Track questions and follow-ups for registered customers."/>
    <Suspense fallback={<p>Loading inquiries...</p>}><InquiryList {...props}/></Suspense>
  </div>;
}

async function InquiryList({searchParams}: Props) {
  const {allowed,user} = await authorize("customers.view");
  if (!allowed) return <AccessDenied/>;
  const manage = can(user.role,"customers.manage");
  const params = await searchParams;
  const q = firstParam(params.q).slice(0,100);
  const status = firstParam(params.status);
  const page = Math.min(parsePage(params.page),1000000);
  const size = 20;
  const db = await getDb();
  const ro = alias(o,"replacement");
  const rows = await db.select({id:i.id,subject:i.subject,details:i.details,created:i.createdAt,resolved:i.resolvedAt,
    customer:c.name,code:c.code,shop:c.businessName,phone:c.phone,agent:e.fullName,
    action:i.action,stage:i.stage,lines:i.lines,orderId:i.orderId,orderNumber:o.number,route:r.code,routeName:r.name,
    replacementId:ro.id,replacementNumber:ro.number,returnAfter:i.returnAfter,
    collectedAt:i.collectedAt,collectedBy:i.collectedBy,repairedAt:i.repairedAt,repairedBy:i.repairedBy,returnedAt:i.returnedAt,returnedBy:i.returnedBy,
    trip:sql<{id:string;number:string;status:string;date:string}|null>`(select json_build_object('id',x.id,'number',x.number,'status',x.status,'date',x.delivery_date) from ${d} x where x.order_id=${ro.id} and x.status<>'cancelled' order by x.assigned_at desc limit 1)`})
    .from(i).innerJoin(c,eq(c.id,i.customerId)).innerJoin(u,eq(u.id,i.createdBy)).innerJoin(e,eq(e.id,u.employeeId))
    .leftJoin(o,eq(o.id,i.orderId)).leftJoin(r,eq(r.id,i.routeId)).leftJoin(ro,eq(ro.id,i.replacementOrderId))
    .where(and(status==="open"?isNull(i.resolvedAt):status==="resolved"?isNotNull(i.resolvedAt):undefined,
      q?or(customerSearch(q),ilike(i.subject,likePattern(q)),ilike(i.details,likePattern(q))):undefined))
    .orderBy(desc(i.createdAt),desc(i.id)).limit(size+1).offset((page-1)*size);
  const url = (n:number)=>"/inquiries?"+new URLSearchParams({q,status,page:String(n)});
  return <>
    {manage && <NewInquiry/>}
    <section className="surface min-w-0 rounded-xl">
      <LiveForm action="/inquiries" className="flex flex-wrap gap-2 p-4">
        <Input name="q" defaultValue={q} maxLength={100} className="min-w-40 flex-1" aria-label="Search inquiries" placeholder="Search customer, phone or inquiry"/>
        <Select name="status" aria-label="Status" defaultValue={status} className="w-auto">
          <option value="">All statuses</option><option value="open">Open</option><option value="resolved">Resolved</option>
        </Select>
        <Button type="submit" variant="outline"><Search/> Search</Button>
        {(q || status) && <Link href="/inquiries" className={buttonVariants({variant:"ghost"})}>Clear</Link>}
      </LiveForm>
      {!rows.length && <div className="grid justify-items-center gap-3 border-t border-border p-10 text-sm text-subtle">
        <MessagesSquare className="size-7 text-primary"/>{q || status || page>1?"No matching inquiries.":"No inquiries yet."}
      </div>}
      {rows.slice(0,size).map(row=><article key={row.id} className="grid gap-2 border-t border-border p-5 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          {row.stage ? <Badge variant={STAGE[row.stage].variant}>{STAGE[row.stage].label}</Badge>
            : <Badge variant={row.resolved?"success":"warning"}>{row.resolved?"Resolved":"Open"}</Badge>}
          {row.action && <Badge variant="muted">{row.action==="replace"?"Replace":"Repair"}</Badge>}
          <h2 className="font-bold wrap-anywhere">{row.subject}</h2>
        </div>
        <p className="font-medium text-primary">{[row.code,row.customer,row.shop,formatPhone(row.phone)].filter(Boolean).join(" / ")}</p>
        <p className="whitespace-pre-wrap wrap-anywhere">{row.details}</p>
        {row.action && <div className="surface-muted grid gap-1.5 rounded-lg p-3">
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {row.orderId && <span>Order <Link className="font-semibold text-primary" href={"/orders/"+row.orderId}>{row.orderNumber}</Link></span>}
            {row.route && <span>Route <strong>{row.route}</strong> {row.routeName}</span>}
            {row.replacementId && <span>Replacement <Link className="font-semibold text-primary" href={"/orders/"+row.replacementId}>{row.replacementNumber}</Link>
              {row.trip && <> · <Link className="text-primary" href={"/deliveries/"+row.trip.id}>{row.trip.number}</Link> {formatDate(row.trip.date)} ({DELIVERY_STATUS[row.trip.status as keyof typeof DELIVERY_STATUS]?.label ?? row.trip.status})</>}
              {!row.trip && row.stage==="deliver_new" && <span className="text-destructive"> · not on a route visit yet — assign it from the order</span>}</span>}
          </span>
          <span>{(row.lines ?? []).map(l=>`${l.name} × ${l.quantity} ${l.unit}`).join(", ")}</span>
          <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle">
            {row.collectedAt && <span>{row.action==="replace"?"New delivered, old taken":"Brought back"} {formatDateTime(row.collectedAt)} by {row.collectedBy}</span>}
            {row.repairedAt && <span>Fixed {formatDateTime(row.repairedAt)} by {row.repairedBy}</span>}
            {row.returnedAt && <span>{row.action==="replace"?"Old one returned to warehouse":"Given back to customer"} {formatDateTime(row.returnedAt)} by {row.returnedBy}</span>}
          </span>
        </div>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-subtle">{formatDateTime(row.created)} by {row.agent}{row.resolved && " / Resolved "+formatDateTime(row.resolved)}</span>
          {manage && !row.action && <StatusButton id={row.id} resolved={!!row.resolved}/>}
          {manage && row.stage==="return_old" && <ServiceStepButton id={row.id} step="warehouse" variant="primary"/>}
          {manage && row.stage==="collect" && <ServiceStepButton id={row.id} step="collected"/>}
          {manage && row.stage==="repairing" && <ServiceStepButton id={row.id} step="repaired" variant="primary"/>}
          {manage && row.stage==="return" && <ServiceStepButton id={row.id} step="returned"/>}
        </div>
      </article>)}
      {(page>1 || rows.length>size) && <nav className="flex items-center justify-end gap-3 border-t border-border p-4 text-sm">
        {page>1 && <Link href={url(page-1)}>Previous</Link>} Page {page}
        {rows.length>size && <Link href={url(page+1)}>Next</Link>}
      </nav>}
    </section>
  </>;
}
