import { Suspense } from "react";
import Link from "next/link";
import { and, desc, eq, ilike, isNotNull, isNull, or } from "drizzle-orm";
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
import { customers as c, inquiries as i, users as u, employees as e } from "@/lib/db/schema";
import { formatDateTime } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { NewInquiry, StatusButton } from "./controls";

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
  const rows = await db.select({id:i.id,subject:i.subject,details:i.details,created:i.createdAt,resolved:i.resolvedAt,
    customer:c.name,code:c.code,shop:c.businessName,phone:c.phone,agent:e.fullName})
    .from(i).innerJoin(c,eq(c.id,i.customerId)).innerJoin(u,eq(u.id,i.createdBy)).innerJoin(e,eq(e.id,u.employeeId))
    .where(and(status==="open"?isNull(i.resolvedAt):status==="resolved"?isNotNull(i.resolvedAt):undefined,
      q?or(customerSearch(q),ilike(i.subject,likePattern(q)),ilike(i.details,likePattern(q))):undefined))
    .orderBy(desc(i.createdAt),desc(i.id)).limit(size+1).offset((page-1)*size);
  const url = (n:number)=>"/inquiries?"+new URLSearchParams({q,status,page:String(n)});
  return <>
    {manage && <NewInquiry/>}
    <section className="surface min-w-0 rounded-xl">
      <form key={url(page)} action="/inquiries" className="flex flex-wrap gap-2 p-4">
        <Input name="q" defaultValue={q} maxLength={100} className="min-w-40 flex-1" aria-label="Search inquiries" placeholder="Search customer, phone or inquiry"/>
        <Select name="status" aria-label="Status" defaultValue={status} className="w-auto">
          <option value="">All statuses</option><option value="open">Open</option><option value="resolved">Resolved</option>
        </Select>
        <Button type="submit" variant="outline"><Search/> Search</Button>
        {(q || status) && <Link href="/inquiries" className={buttonVariants({variant:"ghost"})}>Clear</Link>}
      </form>
      {!rows.length && <div className="grid justify-items-center gap-3 border-t border-border p-10 text-sm text-subtle">
        <MessagesSquare className="size-7 text-primary"/>{q || status || page>1?"No matching inquiries.":"No inquiries yet."}
      </div>}
      {rows.slice(0,size).map(row=><article key={row.id} className="grid gap-2 border-t border-border p-5 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={row.resolved?"success":"warning"}>{row.resolved?"Resolved":"Open"}</Badge>
          <h2 className="font-bold wrap-anywhere">{row.subject}</h2>
        </div>
        <p className="font-medium text-primary">{[row.code,row.customer,row.shop,formatPhone(row.phone)].filter(Boolean).join(" / ")}</p>
        <p className="whitespace-pre-wrap wrap-anywhere">{row.details}</p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-subtle">{formatDateTime(row.created)} by {row.agent}{row.resolved && " / Resolved "+formatDateTime(row.resolved)}</span>
          {manage && <StatusButton id={row.id} resolved={!!row.resolved}/>}
        </div>
      </article>)}
      {(page>1 || rows.length>size) && <nav className="flex items-center justify-end gap-3 border-t border-border p-4 text-sm">
        {page>1 && <Link href={url(page-1)}>Previous</Link>} Page {page}
        {rows.length>size && <Link href={url(page+1)}>Next</Link>}
      </nav>}
    </section>
  </>;
}
