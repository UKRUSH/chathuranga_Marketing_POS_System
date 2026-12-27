import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Download, Gift, Search } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { authorize } from "@/lib/auth/dal";
import { parsePage } from "@/lib/data/search";
import { formatMoney, formatDateTime } from "@/lib/format";
import { formatQty } from "@/lib/products";
import { sampleFilter, sampleLabels } from "@/lib/sample-labels";
import { sampleOrders, listSamples } from "@/lib/samples";
import { orderPackageOptions } from "@/lib/inventory-packages";
import { AssignOrder, IssueForm, SampleActions, SampleRow } from "./controls";

export const metadata = {title:"Sample"};
type Props = {searchParams:Promise<Record<string,string|string[]|undefined>>};
export default function Page(props:Props) {
  return <div className="grid min-w-0 gap-5">
    <PageHeader title="Sample" description="Issue inventory packages to customers and track returns."/>
    <Suspense fallback={<p>Loading samples...</p>}><List {...props}/></Suspense>
  </div>;
}

async function List({searchParams}:Props) {
  const {allowed} = await authorize("samples.manage");
  if (!allowed) return <AccessDenied/>;
  const params = await searchParams;
  const result = sampleFilter.safeParse(params);
  if (!result.success) return <p>Check the date range and filters. <Link className="text-primary" href="/samples">Clear filters</Link></p>;
  const f = result.data;
  const page = Math.min(1000000,parsePage(params.page));
  const query = new URLSearchParams(f).toString();
  const [packages,rows] = await Promise.all([orderPackageOptions(),listSamples(f,page)]);
  const balances=await sampleOrders({ids:rows.flatMap(({sample})=>sample.orderId?[sample.orderId]:[])});
  if (f.id && rows[0]?.sample.status==="first") redirect("/customers/"+rows[0].sample.customerId+"#free-packages");
  return <>
    <IssueForm packages={packages}/>
    <form key={query} action="/samples" className="surface flex flex-wrap items-end gap-3 rounded-xl p-4 text-sm">
      <label className="grid min-w-44 flex-1 gap-1">Search<Input name="q" maxLength={100} defaultValue={f.q} placeholder="Customer, route, package or bill"/></label>
      <label className="grid gap-1">From<Input type="date" name="from" defaultValue={f.from}/></label>
      <label className="grid gap-1">To<Input type="date" name="to" defaultValue={f.to}/></label>
      <label className="grid gap-1">Status<Select name="status" defaultValue={f.status}>
        <option value="">All statuses</option>
        {Object.entries(sampleLabels).filter(([key])=>key!=="first").map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </Select></label>
      <Button type="submit" variant="outline"><Search/> Apply</Button>
      <Link href="/samples" className={buttonVariants({variant:"ghost"})}>{f.id?"All samples":"Clear"}</Link>
      <a href={"/samples/report?"+query} className={buttonVariants()}><Download/> Sample PDF</a>
    </form>
    <section className="surface min-w-0 overflow-hidden rounded-xl">
      <Table aria-label="Samples">
        <THead>
          <TR>
            <TH>Sample ID</TH>
            <TH>Customer</TH>
            <TH>Route</TH>
            <TH>Package</TH>
            <TH>Issued</TH>
            <TH>Status</TH>
            <TH className="text-right">Actions</TH>
          </TR>
        </THead>
        <TBody>
          {!rows.length && <TR><TD colSpan={7}>
            <div className="grid justify-items-center gap-2 p-8 text-subtle"><Gift/>No samples found.</div>
          </TD></TR>}
          {rows.slice(0,20).map(({sample:s,plan,bill})=>{
            const c = s.customer;
            const order=balances.find(o=>o.id===s.orderId);
            return <SampleRow settled={!!order?.settled} id={s.id} status={s.status} key={s.id} number={s.number} initialOpen={f.id===s.id} cells={<>
              <TD className="font-mono font-semibold whitespace-nowrap text-primary">SMP-{s.number}
                <div className="grid font-sans text-xs font-normal text-subtle">{order ? <>
                  <Link href={"/orders/"+order.id} className="text-primary">{order.number}</Link>
                  <span>Total {formatMoney(order.total)}</span>
                  <strong>Remaining {formatMoney(order.remaining)}</strong>
                </> : s.saleId ? bill : "Assign order in Details"}</div></TD>
              <TD>
                <div className="grid gap-1">
                  <strong className="wrap-anywhere">{c.shop || c.name}</strong>
                  <span className="text-xs whitespace-nowrap text-subtle">{c.code} / {c.phone}</span>
                </div>
              </TD>
              <TD>
                <div className="grid gap-1">
                  <span>{c.route || "Unassigned"}</span>
                  {c.routeCode && <span className="text-xs text-subtle">{c.routeCode}</span>}
                </div>
              </TD>
              <TD>
                <div className="grid gap-1">
                  <span className="font-medium wrap-anywhere">{s.packageName}</span>
                  <span className="text-xs text-subtle">{s.lines.length} {s.lines.length===1?"product":"products"}</span>
                </div>
              </TD>
              <TD>
                <div className="grid gap-1">
                  <time className="whitespace-nowrap" dateTime={s.issuedAt.toISOString()}>{formatDateTime(s.issuedAt)}</time>
                  <span className="text-xs text-subtle">{s.issuer}</span>
                </div>
              </TD>
              <TD><Badge variant={s.status==="issued"?"warning":s.status==="returned"?"muted":"success"}>{sampleLabels[s.status]}</Badge></TD>
            </>}>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="surface-muted grid content-start gap-1 rounded-lg p-4 wrap-anywhere">
                  <strong>{c.code} / {c.name} / {c.type}</strong>
                  {c.shop && <span>{c.shop}</span>}
                  <span>{[c.phone,c.phone2].filter(Boolean).join(" / ")}</span>
                  {c.nic && <span>NIC {c.nic}</span>}
                  <span>{[c.address,c.area].filter(Boolean).join(", ") || "No address recorded"}</span>
                  <span>Route {c.routeCode} {c.route || "unassigned"} {c.stop && " / Stop "+c.stop}</span>
                </div>
                <div>
                  <strong>Products issued</strong>
                  {s.lines.map(l=><div className="flex justify-between gap-3 border-b border-border py-2" key={l.productId}>
                    <span>{l.name}</span><b>{formatQty(l.quantity,l.unit)}</b>
                  </div>)}
                  {bill && <p className="mt-3">Bill <Link className="font-semibold text-primary" href={s.saleId?"/sales/"+s.saleId:"/orders/"+s.orderId}>{bill}</Link>
                    {plan && <> / Plan <Link className="font-semibold text-primary" href={"/payments/installments?tab=all&q="+encodeURIComponent(plan)}>{plan}</Link></>}</p>}
                </div>
              </div>
              {!s.orderId && !s.saleId && <AssignOrder id={s.id} customerId={s.customerId}/>}
              {s.status==="issued" ? <SampleActions id={s.id}/> :
                <p className="text-subtle">{sampleLabels[s.status]} / {formatDateTime(s.completedAt)} by {s.handler}</p>}
            </SampleRow>;
          })}
        </TBody>
      </Table>
    </section>
    {(page>1 || rows.length>20) && <nav className="flex justify-end gap-4">
      {page>1 && <Link href={"/samples?"+query+"&page="+(page-1)}>Previous</Link>} Page {page}
      {rows.length>20 && <Link href={"/samples?"+query+"&page="+(page+1)}>Next</Link>}
    </nav>}
  </>;
}
