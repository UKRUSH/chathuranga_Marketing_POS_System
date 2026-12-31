import { Suspense } from "react";
import Link from "next/link";
import { PackageX, Search } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { firstParam, parsePage } from "@/lib/data/search";
import { listDamage, DAMAGE_STAGES as STAGES } from "@/lib/data/damage";
import { DELIVERY_STATUS } from "@/lib/delivery-labels";
import { formatDate, formatDateTime } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { formatQty } from "@/lib/products";
import { ServiceStepButton } from "../controls";
import { ScrollNav } from "@/components/scroll-nav";
import { LiveForm } from "@/components/live-form";

export const metadata = { title: "Damage" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const CHIPS: { value: string; label: string }[] = [
  { value: "", label: "All" },
  { value: "open", label: "Open" },
  { value: "deliver_new", label: "New product to give" },
  { value: "return_old", label: "Old product to return" },
  { value: "collect", label: "To collect" },
  { value: "repairing", label: "Repairing" },
  { value: "return", label: "To give back" },
  { value: "done", label: "Done" },
];

export default function Page(props: Props) {
  return (
    <div className="grid gap-5">
      <PageHeader title="Damage" description="Damaged products customers reported — replaced with a new one or repaired and given back." />
      <Suspense fallback={<p>Loading damaged items...</p>}>
        <DamageList {...props} />
      </Suspense>
    </div>
  );
}

async function DamageList({ searchParams }: Props) {
  const { allowed, user } = await authorize("customers.view");
  if (!allowed) return <AccessDenied />;
  const manage = can(user.role, "customers.manage");
  const params = await searchParams;
  const q = firstParam(params.q).slice(0, 100);
  const stage = firstParam(params.stage);
  const action = firstParam(params.action);
  const page = Math.min(parsePage(params.page), 1000000);
  const size = 25;
  const { rows, counts } = await listDamage({ q, stage, action, page, size });
  const count = (v: string) => counts[v as keyof typeof counts] ?? 0;
  const href = (next: Record<string, string>) => {
    const p = new URLSearchParams();
    const all = { q, stage, action, ...next };
    for (const [k, v] of Object.entries(all)) if (v) p.set(k, v);
    return "/inquiries/damage" + (p.size ? "?" + p : "");
  };

  return (
    <section className="surface min-w-0 overflow-hidden rounded-xl">
      <LiveForm action="/inquiries/damage" className="flex flex-wrap gap-2 p-4">
        <Input name="q" defaultValue={q} maxLength={100} className="min-w-40 flex-1" aria-label="Search damaged items" placeholder="Customer, phone, product, order or route" />
        {action && <input type="hidden" name="action" value={action} />}
        {stage && <input type="hidden" name="stage" value={stage} />}
        <Button type="submit" variant="outline"><Search /> Search</Button>
        {(q || stage || action) && <Link href="/inquiries/damage" className={buttonVariants({ variant: "ghost" })}>Clear</Link>}
      </LiveForm>
      <ScrollNav current={action} aria-label="Replace or repair" className="prod-chips flex gap-1.5 overflow-x-auto border-t border-border px-4 pt-2.5">
        {[{ value: "", label: "Replace & repair" }, { value: "replace", label: "Replace" }, { value: "repair", label: "Repair" }].map((x) => {
          const active = action === x.value;
          return (
            <Link key={x.value || "both"} href={href({ action: x.value, page: "" })} scroll={false} className="prod-chip" aria-current={active ? "page" : undefined} data-active={active ? "" : undefined}>
              {x.label}
            </Link>
          );
        })}
      </ScrollNav>
      <ScrollNav current={stage} aria-label="Filter by stage" className="prod-chips flex gap-1.5 overflow-x-auto border-b border-border px-4 py-2.5">
        {CHIPS.map((x) => {
          const active = stage === x.value;
          return (
            <Link key={x.value || "all"} href={href({ stage: x.value, page: "" })} scroll={false} className="prod-chip" aria-current={active ? "page" : undefined} data-active={active ? "" : undefined}>
              {x.label}<span className="prod-chip-count">{count(x.value)}</span>
            </Link>
          );
        })}
      </ScrollNav>
      <Table aria-label="Damaged items">
        <THead>
          <TR>
            <TH>Reported</TH>
            <TH>Customer</TH>
            <TH>Damaged products</TH>
            <TH>Order / route</TH>
            <TH>Action</TH>
            <TH>Progress</TH>
            <TH className="text-right">Next step</TH>
          </TR>
        </THead>
        <TBody>
          {!rows.length && (
            <TR>
              <TD colSpan={7}>
                <div className="grid justify-items-center gap-2 p-8 text-sm text-subtle"><PackageX className="size-7 text-primary" />{q || stage || action ? "No matching damaged items." : "No damaged items reported yet."}</div>
              </TD>
            </TR>
          )}
          {rows.slice(0, size).map((x) => {
            const st = x.stage ? STAGES[x.stage] : null;
            return (
              <TR key={x.id}>
                <TD className="whitespace-nowrap">{formatDate(x.created)}</TD>
                <TD>
                  <Link href={`/customers/${x.customerId}`} className="font-semibold hover:text-primary">{x.shop ?? x.customer}</Link>
                  <div className="text-xs whitespace-nowrap text-subtle">{x.code} · {formatPhone(x.phone)}</div>
                </TD>
                <TD>
                  {(x.lines ?? []).map((l) => (
                    <div key={l.orderItemId} className="whitespace-nowrap"><strong>{l.name}</strong> <span className="text-subtle">× {formatQty(l.quantity, l.unit)}</span></div>
                  ))}
                  {x.details && !x.details.startsWith("Damaged product from") && <div className="max-w-56 text-xs text-subtle wrap-anywhere">{x.details}</div>}
                </TD>
                <TD className="whitespace-nowrap">
                  {x.orderId && <Link href={`/orders/${x.orderId}`} className="font-mono text-primary">{x.orderNumber}</Link>}
                  <div className="text-xs text-subtle">{x.route ? `${x.route} · ${x.routeName}` : "No route"}</div>
                </TD>
                <TD className="whitespace-nowrap">
                  <Badge variant={x.action === "replace" ? "default" : "muted"}>{x.action === "replace" ? "Replace" : "Repair"}</Badge>
                  {x.replacementId && <Link href={`/orders/${x.replacementId}`} className="mt-1 block font-mono text-xs text-primary">{x.replacementNumber}</Link>}
                </TD>
                <TD>
                  {st && <Badge variant={st.variant}>{st.label}</Badge>}
                  <ol className="mt-1.5 grid gap-0.5 text-xs">
                    {(x.action === "replace"
                      ? [
                          { label: "New product delivered, old one taken", at: x.collectedAt, extra: x.trip ? <Link href={`/deliveries/${x.trip.id}`} className="text-primary">{x.trip.number} · {formatDate(x.trip.date)}{x.trip.status !== "delivered" ? ` · ${DELIVERY_STATUS[x.trip.status as keyof typeof DELIVERY_STATUS]?.label ?? x.trip.status}` : ""}</Link> : x.stage === "deliver_new" ? <span className="text-destructive">not on a route visit yet</span> : null },
                          { label: "Old product returned to warehouse", at: x.returnedAt },
                        ]
                      : [
                          { label: "Brought back from customer", at: x.collectedAt },
                          { label: "Fixed", at: x.repairedAt },
                          { label: "Given back to customer", at: x.returnedAt },
                        ]
                    ).map((step, n) => (
                      <li key={n} className={step.at ? "text-foreground" : "text-subtle"}>
                        <span aria-hidden className={step.at ? "text-success" : undefined}>{step.at ? "✓" : "○"}</span> {step.label}
                        {step.at && <span className="text-subtle"> · {formatDateTime(step.at)}</span>}
                        {"extra" in step && step.extra && <span className="block pl-4">{step.extra}</span>}
                      </li>
                    ))}
                  </ol>
                </TD>
                <TD className="text-right">
                  {manage && x.stage === "return_old" && <ServiceStepButton id={x.id} step="warehouse" variant="primary" />}
                  {manage && x.stage === "collect" && <ServiceStepButton id={x.id} step="collected" />}
                  {manage && x.stage === "repairing" && <ServiceStepButton id={x.id} step="repaired" variant="primary" />}
                  {manage && x.stage === "return" && <ServiceStepButton id={x.id} step="returned" />}
                  {x.stage === "deliver_new" && x.replacementId && <Link href={`/orders/${x.replacementId}`} className={buttonVariants({ variant: "outline", size: "sm" })}>Open order</Link>}
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
      {(page > 1 || rows.length > size) && (
        <nav className="flex items-center justify-end gap-3 border-t border-border p-4 text-sm">
          {page > 1 && <Link href={href({ page: String(page - 1) })}>Previous</Link>} Page {page}
          {rows.length > size && <Link href={href({ page: String(page + 1) })}>Next</Link>}
        </nav>
      )}
    </section>
  );
}
